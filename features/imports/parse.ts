import Papa from "papaparse";

const REQUIRED_COLUMNS = ["email", "full_name"] as const;
const KNOWN_COLUMNS = [
  "email",
  "full_name",
  "job_title",
  "department",
  "manager_email",
  "role",
  "annual_allowance",
  "opening_balance",
] as const;
const MAX_FILE_BYTES = 1024 * 1024;

export type ImportFileError =
  | { field: "file"; message: string }
  | { field: "headers"; message: string };

export type ParsedImportFile =
  | { ok: false; errors: ImportFileError[] }
  | { ok: true; rows: { rowNumber: number; values: Record<string, string> }[] };

const normalizeHeader = (header: string) => header.trim().toLowerCase().replaceAll(" ", "_");

const isCsvFile = (name: string, type?: string) =>
  name.toLowerCase().endsWith(".csv") && (!type || /csv/i.test(type));

const delimiterCounts = (content: string, delimiter: string) => {
  const parsed = Papa.parse(content, { header: true, skipEmptyLines: "greedy", delimiter });
  return Object.keys(parsed.meta.fields ?? []).length;
};

function parseContent(content: string) {
  const commaColumns = delimiterCounts(content, ",");
  const semicolonColumns = delimiterCounts(content, ";");
  return Papa.parse<Record<string, string>>(content, {
    header: true,
    skipEmptyLines: "greedy",
    delimiter: commaColumns >= semicolonColumns ? "," : ";",
  });
}

export function parseImportFile({ name, type, size, text }: { name: string; type?: string; size: number; text: string }): ParsedImportFile {
  if (size > MAX_FILE_BYTES) return { ok: false, errors: [{ field: "file", message: "The file must be 1 MB or smaller" }] };
  if (!isCsvFile(name, type)) return { ok: false, errors: [{ field: "file", message: "Choose a .csv file" }] };

  const content = text.startsWith("﻿") ? text.slice(1) : text;
  const parsed = parseContent(content);
  if (parsed.errors.length > 0) return { ok: false, errors: [{ field: "file", message: "The file is not valid CSV" }] };

  const headers = (parsed.meta.fields ?? []).map(normalizeHeader);
  const unknown = headers.filter((header) => !(KNOWN_COLUMNS as readonly string[]).includes(header));
  if (unknown.length > 0) {
    return { ok: false, errors: [{ field: "headers", message: `Unknown column${unknown.length === 1 ? "" : "s"}: ${unknown.join(", ")}` }] };
  }
  const missing = REQUIRED_COLUMNS.filter((header) => !headers.includes(header));
  if (missing.length > 0) {
    return { ok: false, errors: [{ field: "headers", message: `Missing column${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}` }] };
  }

  return {
    ok: true,
    rows: parsed.data.map((values, index) => ({
      rowNumber: index + 1,
      values: Object.fromEntries(Object.entries(values).map(([header, value]) => [normalizeHeader(header), value])),
    })),
  };
}
