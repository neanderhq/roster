// CSV for the reports. No server-only imports, so unit tests can use it directly.

export type CsvCell = string | number | null | undefined;

/** The UTF-8 byte order mark, so Excel opens accented names correctly. */
export const CSV_BOM = "﻿";

const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * One cell. Text that a spreadsheet could run as a formula (it starts with = + - @, a tab or
 * a carriage return) gets a leading apostrophe. Numbers are written as numbers.
 */
export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  const text = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function csvLine(cells: CsvCell[]): string {
  return `${cells.map(csvCell).join(",")}\r\n`;
}

/** Splits CSV text back into rows. Used by tests to read an export. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const source = text.startsWith(CSV_BOM) ? text.slice(1) : text;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i]!;
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** A CSV body as a stream: the BOM, the header, then the rows in small chunks. */
export function csvStream(header: string[], rows: Iterable<CsvCell[]>, footer: CsvCell[][] = []): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const iterator = (function* () {
    yield CSV_BOM + csvLine(header);
    let chunk = "";
    let count = 0;
    for (const row of rows) {
      chunk += csvLine(row);
      count += 1;
      if (count % 200 === 0) {
        yield chunk;
        chunk = "";
      }
    }
    for (const row of footer) chunk += csvLine(row);
    if (chunk) yield chunk;
  })();
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = iterator.next();
      if (next.done) controller.close();
      else controller.enqueue(encoder.encode(next.value));
    },
  });
}
