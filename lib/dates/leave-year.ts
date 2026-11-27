import type { IsoDate } from "./iso";

/** The leave year is the calendar year. */
export function leaveYear(date: IsoDate): number {
  return Number(date.slice(0, 4));
}

export function sameLeaveYear(a: IsoDate, b: IsoDate): boolean {
  return leaveYear(a) === leaveYear(b);
}

export function yearBounds(year: number): { start: IsoDate; end: IsoDate } {
  const padded = String(year).padStart(4, "0");
  return { start: `${padded}-01-01` as IsoDate, end: `${padded}-12-31` as IsoDate };
}
