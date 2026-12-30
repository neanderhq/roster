import { addDays, daysBetween, weekday, type IsoDate } from "./iso";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const dayMonth = (date: string) => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;

/** "Wed 9 Jun" */
export function formatDay(date: IsoDate): string {
  return `${WEEKDAYS[weekday(date)]} ${dayMonth(date)}`;
}

/** "9 Jun 2027" */
export const formatDate = (date: string): string => `${dayMonth(date)} ${date.slice(0, 4)}`;

/** "Mon 7 – Fri 11 Jun", "Mon 7 Jun" or "Fri 28 May – Mon 1 Jun". */
export function formatLongRange(start: IsoDate, end: IsoDate): string {
  if (start === end) return formatDay(start);
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  const first = sameMonth ? `${WEEKDAYS[weekday(start)]} ${Number(start.slice(8, 10))}` : formatDay(start);
  return `${first} – ${formatDay(end)}`;
}

/** What a half first or last day adds to a range: "morning", "afternoon", "from midday" and so on. Empty for whole days. */
export function halfDayNote({ startDate, endDate, startsAtNoon, endsAtNoon }: { startDate: string; endDate: string; startsAtNoon?: boolean; endsAtNoon?: boolean }): string {
  if (startDate === endDate) return startsAtNoon ? "afternoon" : endsAtNoon ? "morning" : "";
  if (startsAtNoon && endsAtNoon) return "from midday to midday";
  return startsAtNoon ? "from midday" : endsAtNoon ? "until midday" : "";
}

/** "Mon 7 Jun, afternoon": the long range with its half days. */
export function formatLeave(leave: { startDate: IsoDate; endDate: IsoDate; startsAtNoon?: boolean; endsAtNoon?: boolean }): string {
  const note = halfDayNote(leave);
  return `${formatLongRange(leave.startDate, leave.endDate)}${note ? `, ${note}` : ""}`;
}

/** In the order of the ISO numbers 1 to 7. */
export const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

/** "Mon–Fri" for "12345", "Mon, Wed" for "13". */
export function formatWeekdays(weekdays: string): string {
  const names = [...weekdays].map((day) => WEEKDAY_NAMES[Number(day) - 1]!.slice(0, 3));
  return names.length > 2 && "1234567".includes(weekdays) ? `${names[0]}–${names.at(-1)}` : names.join(", ");
}

/** The Monday to Sunday week that contains `date`. */
export function weekOf(date: IsoDate): { start: IsoDate; end: IsoDate } {
  const offset = (weekday(date) + 6) % 7;
  const start = addDays(date, -offset);
  return { start, end: addDays(start, 6) };
}

/** First and last day of the month containing `date`. */
export function monthOf(date: IsoDate): { start: IsoDate; end: IsoDate } {
  const start = `${date.slice(0, 8)}01` as IsoDate;
  const next = addDays(`${date.slice(0, 8)}28` as IsoDate, 4);
  const end = addDays(`${next.slice(0, 8)}01` as IsoDate, -1);
  return { start, end };
}

/** The day of a moment, for lists where the time says nothing. */
export function formatInstantDay(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: timezone, day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}

/** "27 Nov 2026, 12:19" in the given IANA time zone. */
export function formatInstant(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: timezone, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
}

/** How far a coming day is: "today", "tomorrow", "in 5 days", "in 15 weeks". */
export function formatAhead(today: IsoDate, date: IsoDate): string {
  const days = daysBetween(today, date);
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  if (days < 14) return `in ${days} days`;
  return `in ${Math.round(days / 7)} weeks`;
}
