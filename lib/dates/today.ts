import { getClock, type Clock } from "@/lib/clock";
import type { IsoDate } from "./iso";

/** Today's date in `timezone` (an IANA name), taken from the app clock. */
export function today(timezone: string, clock: Clock = getClock()): IsoDate {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(clock.now()) as IsoDate;
}
