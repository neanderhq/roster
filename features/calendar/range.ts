import { addDays, daysBetween, eachDate, type IsoDate } from "@/lib/dates/iso";
import { weekOf } from "@/lib/dates/format";

// Shared by the page, its controls and tests. No server-only imports.

export const RANGES = [
  { id: "3d", label: "3 days", days: 3 },
  { id: "1w", label: "1 week", days: 7 },
  { id: "2w", label: "2 weeks", days: 14 },
] as const;
export type RangeId = (typeof RANGES)[number]["id"];

export const isRange = (value: unknown): value is RangeId => RANGES.some((range) => range.id === value);
const lengthOf = (range: RangeId) => RANGES.find((item) => item.id === range)!.days;

/** The cookie that remembers a person's choice in this browser. It carries whose choice it is. */
export const RANGE_COOKIE = "calendar-range";
export const rememberedRange = (cookie: string | undefined, viewerId: string): RangeId | null => {
  const [owner, range] = (cookie ?? "").split("|");
  return owner === viewerId && isRange(range) ? range : null;
};

/** Three days start on the day itself; weeks start on Monday. */
export const firstDay = (range: RangeId, date: IsoDate): IsoDate => (range === "3d" ? date : weekOf(date).start);

export function rangeDays(range: RangeId, from: IsoDate): IsoDate[] {
  const start = firstDay(range, from);
  return [...eachDate(start, addDays(start, lengthOf(range) - 1))];
}

export const shiftRange = (range: RangeId, start: IsoDate, by: -1 | 1): IsoDate => addDays(start, by * lengthOf(range));

/** Where another range opens: around today when today is in view, otherwise at the first day in view. */
export function switchRange(to: RangeId, days: IsoDate[], today: IsoDate): IsoDate {
  const shown = daysBetween(days[0]!, today) >= 0 && daysBetween(today, days.at(-1)!) >= 0;
  return firstDay(to, shown ? today : days[0]!);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "28 Dec 2026 – 3 Jan 2027", "28 Jan – 3 Feb 2027" or "4 – 10 Jan 2027". */
export function rangeTitle(start: IsoDate, end: IsoDate): string {
  const [day, month, year] = [Number(start.slice(8)), MONTHS[Number(start.slice(5, 7)) - 1], start.slice(0, 4)];
  const last = `${Number(end.slice(8))} ${MONTHS[Number(end.slice(5, 7)) - 1]} ${end.slice(0, 4)}`;
  if (start === end) return last;
  if (start.slice(0, 7) === end.slice(0, 7)) return `${day} – ${last}`;
  return start.slice(0, 4) === end.slice(0, 4) ? `${day} ${month} – ${last}` : `${day} ${month} ${year} – ${last}`;
}
