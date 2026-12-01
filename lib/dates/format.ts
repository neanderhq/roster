import { addDays, weekday, type IsoDate } from "./iso";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const dayMonth = (date: string) => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;

/** "Wed 9 Jun" */
export function formatDay(date: IsoDate): string {
  return `${WEEKDAYS[weekday(date)]} ${dayMonth(date)}`;
}

/** "Mon 7 – Fri 11 Jun", "Mon 7 Jun" or "Fri 28 May – Mon 1 Jun". */
export function formatLongRange(start: IsoDate, end: IsoDate): string {
  if (start === end) return formatDay(start);
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  const first = sameMonth ? `${WEEKDAYS[weekday(start)]} ${Number(start.slice(8, 10))}` : formatDay(start);
  return `${first} – ${formatDay(end)}`;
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

/** "27 Nov 2026, 12:19" in the given IANA time zone. */
export function formatInstant(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: timezone, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
}
