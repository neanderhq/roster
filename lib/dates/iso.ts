/** A calendar date as `YYYY-MM-DD`, with no time and no timezone. Create one with `parseIsoDate`. */
export type IsoDate = string & { __brand: "IsoDate" };

const ISO_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

function toUtc(date: IsoDate): number {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return Date.UTC(year, month - 1, day);
}

function fromUtc(ms: number): IsoDate {
  return new Date(ms).toISOString().slice(0, 10) as IsoDate;
}

/** Accepts `YYYY-MM-DD` for a real calendar date. Returns null for anything else (31 Feb, 2027-1-1, ...). */
export function parseIsoDate(value: unknown): IsoDate | null {
  if (typeof value !== "string") return null;
  const match = ISO_PATTERN.exec(value);
  if (!match) return null;
  const [, year, month, day] = match.map(Number) as [number, number, number, number];
  const probe = new Date(Date.UTC(year, month - 1, day));
  // `Date.UTC` treats years 0-99 as 1900-1999; reject them rather than guess.
  if (year < 100) return null;
  const real = probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
  return real ? (value as IsoDate) : null;
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return fromUtc(toUtc(date) + days * DAY_MS);
}

/** 0 = Sunday ... 6 = Saturday, computed in UTC so the server's timezone never matters. */
export function weekday(date: IsoDate): number {
  return new Date(toUtc(date)).getUTCDay();
}

export function isWeekend(date: IsoDate): boolean {
  const day = weekday(date);
  return day === 0 || day === 6;
}

/** Negative when `a` is before `b`, zero when equal, positive when after. */
export function compare(a: IsoDate, b: IsoDate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Whole days from `a` to `b` (positive when `b` is later). */
export function daysBetween(a: IsoDate, b: IsoDate): number {
  return Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
}

/** Every date from `start` to `end` inclusive. Yields nothing when `end` is before `start`. */
export function* eachDate(start: IsoDate, end: IsoDate): Generator<IsoDate, void, undefined> {
  for (let current = start; compare(current, end) <= 0; current = addDays(current, 1)) yield current;
}
