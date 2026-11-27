import { addDays, type IsoDate } from "@/lib/dates/iso";

// Shared by the page and tests. No server-only imports.

/** `2027-03` → ok. Anything else is not a month. */
export const isMonth = (value: unknown): value is string => typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && Number(value.slice(0, 4)) >= 2000;

export function monthDays(month: string): IsoDate[] {
  const first = `${month}-01` as IsoDate;
  const days: IsoDate[] = [];
  for (let day = first, i = 0; day.startsWith(month) && i < 31; day = addDays(day, 1), i += 1) days.push(day);
  return days;
}

export function shiftMonth(month: string, by: number): string {
  const [year, number] = month.split("-").map(Number) as [number, number];
  const index = year * 12 + (number - 1) + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}
