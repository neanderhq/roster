import { parseIsoDate, type IsoDate } from "@/lib/dates/iso";

export type HolidayLine = { line: number; date: IsoDate; name: string };
export type HolidayLineError = { line: number; text: string; message: string };

const MAX_LINES = 200;

/**
 * Parses one `YYYY-MM-DD Name` holiday per line. Blank lines are skipped; line numbers count
 * every line, so they match what the person pasted.
 */
export function parseHolidayLines(text: string): { entries: HolidayLine[]; errors: HolidayLineError[] } {
  const entries: HolidayLine[] = [];
  const errors: HolidayLineError[] = [];
  const seen = new Map<string, number>();
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  if (lines.length > MAX_LINES) {
    return { entries, errors: [{ line: MAX_LINES + 1, text: "", message: `Paste at most ${MAX_LINES} lines` }] };
  }
  lines.forEach((raw, index) => {
    const line = index + 1;
    const trimmed = raw.trim();
    if (!trimmed) return;
    const match = /^(\S+)\s+(.+)$/.exec(trimmed);
    if (!match) {
      errors.push({ line, text: trimmed, message: "Use the form YYYY-MM-DD Name" });
      return;
    }
    const date = parseIsoDate(match[1]);
    if (!date) {
      errors.push({ line, text: trimmed, message: "Enter a real date as YYYY-MM-DD" });
      return;
    }
    const name = match[2]!.trim();
    if (name.length > 80) {
      errors.push({ line, text: trimmed, message: "The name must be 80 characters or fewer" });
      return;
    }
    const firstLine = seen.get(date);
    if (firstLine !== undefined) {
      errors.push({ line, text: trimmed, message: `${date} is already on line ${firstLine}` });
      return;
    }
    seen.set(date, line);
    entries.push({ line, date, name });
  });
  return { entries, errors };
}
