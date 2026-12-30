import Papa from "papaparse";
import { parseIsoDate, type IsoDate } from "@/lib/dates/iso";

// Shared by the server and the browser. No server-only imports.

export type HolidayLine = { line: number; date: IsoDate; name: string };
export type HolidayLineError = { line: number; text: string; message: string };
/** How to read 03/04/2027. */
export type DayOrder = "day" | "month";
export type ParsedHolidays = {
  entries: HolidayLine[];
  errors: HolidayLineError[];
  /** A date that could be read both ways, when nothing else in the list settles it. The caller asks once. */
  ask: string | null;
};

export const MAX_LINES = 500;
export const MAX_TEXT = 200_000;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const monthOf = (word: string) => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const YEAR_FIRST = "(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})";
const YEAR_LAST = "(\\d{1,2})([-/.])(\\d{1,2})[-/.](\\d{4}|\\d{2})";
const DAY_WORD = `(\\d{1,2})[ -](${MONTH})[ ,-]+(\\d{4}|\\d{2})`;
const WORD_DAY = `(${MONTH}) (\\d{1,2}),? (\\d{4})`;
const ANY_DATE = [YEAR_FIRST, YEAR_LAST, DAY_WORD, WORD_DAY].map((form) => form.replace(/\((?!\?)/g, "(?:")).join("|");
/** Excel may add the time of midnight to a date. */
const MIDNIGHT = "(?:[ T]0{1,2}:00(?::00)?)?";
const isDateLike = (text: string) => new RegExp(`^(?:${ANY_DATE})${MIDNIGHT}$`, "i").test(text.trim());
const whole = (form: string, text: string) => new RegExp(`^${form}${MIDNIGHT}$`, "i").exec(text.trim());

const build = (year: string, month: number, day: number) =>
  parseIsoDate(`${year.length === 2 ? `20${year}` : year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`);

/** The day and month numbers of a date like 03/04/2027. Dots are always day first. */
function slashed(text: string) {
  const match = whole(YEAR_LAST, text);
  return match ? { a: Number(match[1]), b: Number(match[3]), dots: match[2] === ".", year: match[4]! } : null;
}

function readDate(text: string, order: DayOrder): IsoDate | null {
  let match = whole(YEAR_FIRST, text);
  if (match) return build(match[1]!, Number(match[2]), Number(match[3]));
  const numbers = slashed(text);
  if (numbers) {
    const dayFirst = numbers.dots || numbers.a > 12 || (numbers.b <= 12 && order === "day");
    return dayFirst ? build(numbers.year, numbers.b, numbers.a) : build(numbers.year, numbers.a, numbers.b);
  }
  match = whole(DAY_WORD, text);
  if (match) return build(match[3]!, monthOf(match[2]!), Number(match[1]));
  match = whole(WORD_DAY, text);
  return match ? build(match[3]!, monthOf(match[1]!), Number(match[2])) : null;
}

const clean = (cell: string | undefined) => (cell ?? "").trim();
const DATE_TITLES = ["date", "day", "holiday date", "holiday_date"];
const NAME_TITLES = ["name", "holiday", "holiday name", "holiday_name", "description", "title"];

/** Rows of cells with their line numbers, whatever separates them. A plain list is a date, a space and a name. */
function readRows(text: string): Array<{ line: number; cells: string[] }> {
  const read = (delimiter: string) => {
    const rows: Array<{ line: number; cells: string[] }> = [];
    let from = 0;
    Papa.parse<string[]>(text, {
      delimiter,
      step: ({ data, meta }) => {
        rows.push({ line: text.slice(0, from).split("\n").length, cells: data.map(clean) });
        from = meta.cursor;
      },
    });
    return rows.filter((row) => row.cells.some(Boolean));
  };
  const score = (rows: ReturnType<typeof read>) => rows.filter((row) => row.cells.length > 1 && (row.cells.some(isDateLike) || DATE_TITLES.includes(row.cells[0]!.toLowerCase()))).length;
  const best = [",", ";", "\t"].map(read).map((rows) => ({ rows, score: score(rows) })).sort((a, b) => b.score - a.score)[0]!;
  if (best.score > 0) return best.rows;
  const prefix = new RegExp(`^(${ANY_DATE}|\\S+)\\s+(.+)$`, "i");
  return text.split("\n").flatMap((raw, index) => {
    const line = raw.trim();
    const match = prefix.exec(line);
    return line ? [{ line: index + 1, cells: match ? [match[1]!, match[2]!] : [line] }] : [];
  });
}

/**
 * Reads holidays from a CSV file or a pasted list: comma, semicolon or tab, quoted or not, with
 * or without a header. Line numbers match the file. Years after `lastYear` are a problem.
 */
export function parseHolidays(source: string, { order, lastYear }: { order?: DayOrder; lastYear: number }): ParsedHolidays {
  const errors: HolidayLineError[] = [];
  const entries: HolidayLine[] = [];
  let rows = readRows(source.replace(/^﻿/, "").replace(/\r\n?/g, "\n"));
  // Excel writes its separator on a line of its own.
  if (/^sep=/i.test(rows[0]?.cells[0] ?? "")) rows = rows.slice(1);

  let dateAt = 0;
  let nameAt = 1;
  const titles = (rows[0]?.cells ?? []).map((cell) => cell.toLowerCase());
  if (titles.some((title) => DATE_TITLES.includes(title)) && !rows[0]!.cells.some(isDateLike)) {
    dateAt = titles.findIndex((title) => DATE_TITLES.includes(title));
    nameAt = titles.findIndex((title, index) => index !== dateAt && NAME_TITLES.includes(title));
    if (nameAt < 0) nameAt = dateAt === 0 ? 1 : 0;
    rows = rows.slice(1);
  } else if (rows.length > 0 && rows.every((row) => !isDateLike(row.cells[0]!) && isDateLike(row.cells[1] ?? ""))) {
    [dateAt, nameAt] = [1, 0];
  }
  if (rows.length > MAX_LINES) return { entries, errors: [{ line: rows[MAX_LINES]!.line, text: "", message: `Use at most ${MAX_LINES} holidays at a time` }], ask: null };

  // One date that can only be read one way settles the others, unless the list mixes both.
  const pairs = rows.flatMap((row) => slashed(clean(row.cells[dateAt])) ?? []).filter((pair) => !pair.dots);
  const dayFirst = pairs.some((pair) => pair.a > 12 && pair.b <= 12);
  const monthFirst = pairs.some((pair) => pair.b > 12 && pair.a <= 12);
  const settled = order ?? (dayFirst !== monthFirst ? (dayFirst ? "day" : "month") : undefined);
  const open = rows.map((row) => clean(row.cells[dateAt])).find((text) => {
    const pair = slashed(text);
    return pair && !pair.dots && pair.a <= 12 && pair.b <= 12 && pair.a !== pair.b;
  });

  const seen = new Map<string, number>();
  for (const { line, cells } of rows) {
    const text = cells.filter(Boolean).join(" ");
    const problem = (message: string) => errors.push({ line, text, message });
    const raw = clean(cells[dateAt]);
    const name = clean(cells[nameAt]);
    const date = readDate(raw, settled ?? "day");
    if (!raw) problem("The date is missing");
    else if (!date) problem(`“${raw.slice(0, 40)}” is not a real date`);
    else if (!name) problem("The name is missing");
    else if (name.length > 80) problem("The name must be 80 characters or fewer");
    else if (Number(date.slice(0, 4)) > lastYear) problem(`Only up to ${lastYear}`);
    else if (date < "2000-01-01") problem("Only from 2000");
    else if (seen.has(date)) problem(`The same date is already on line ${seen.get(date)}`);
    else {
      seen.set(date, line);
      entries.push({ line, date, name });
    }
  }
  return { entries, errors, ask: settled === undefined ? (open ?? null) : null };
}
