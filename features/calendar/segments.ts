import { addDays, daysBetween, eachDate, isWeekend, weekday, type IsoDate } from "@/lib/dates/iso";
import { countWorkingDays } from "@/lib/dates/working-days";
import { formatDay } from "@/lib/dates/format";

// Shared by the server and the browser. No server-only imports.

export type Segment = {
  start: IsoDate;
  end: IsoDate;
  /** Working days of the leave in this segment. */
  days: number;
  /** The day before and the day after the leave are shown too, so its ends are clear. */
  inside: boolean;
  weekend: boolean;
  holiday: string | null;
  top: string;
  bottom: string;
};
export type LeaveSegments = { unit: "day" | "week" | "month"; segments: Segment[] };

const DAYS = 14;
/** About four months. More columns than this are too narrow to read on a phone. */
const WEEKS = 18;
const month = (date: IsoDate) => formatDay(date).split(" ")[2]!;

/** One leave cut into days, or into weeks when it is longer than two weeks, or into months. Null when there is nothing to draw. */
export function leaveSegments(start: IsoDate, end: IsoDate, holidays: Readonly<Record<string, string>>): LeaveSegments | null {
  const length = daysBetween(start, end) + 1;
  if (length < 1 || length > 731) return null;
  const closed = new Set(Object.keys(holidays) as IsoDate[]);

  if (length <= DAYS) {
    return {
      unit: "day",
      segments: [...eachDate(addDays(start, -1), addDays(end, 1))].map((day) => ({
        start: day,
        end: day,
        days: countWorkingDays(day, day, closed).days,
        inside: day >= start && day <= end,
        weekend: isWeekend(day),
        holiday: holidays[day] ?? null,
        top: formatDay(day).slice(0, 3),
        bottom: String(Number(day.slice(8))),
      })),
    };
  }

  const cut = (last: (day: IsoDate) => IsoDate) => {
    const parts: Array<{ start: IsoDate; end: IsoDate }> = [];
    for (let from = start; from <= end; from = addDays(parts.at(-1)!.end, 1)) {
      const to = last(from);
      parts.push({ start: from, end: to < end ? to : end });
    }
    return parts;
  };
  const weeks = cut((day) => addDays(day, (7 - weekday(day)) % 7));
  const unit = weeks.length <= WEEKS ? "week" : "month";
  const parts = unit === "week" ? weeks : cut((day) => addDays(`${addDays(`${day.slice(0, 7)}-28` as IsoDate, 4).slice(0, 7)}-01` as IsoDate, -1));
  return {
    unit,
    segments: parts.map((part, index) => {
      const newMonth = index === 0 || month(parts[index - 1]!.start) !== month(part.start);
      return {
        ...part,
        days: countWorkingDays(part.start, part.end, closed).days,
        inside: true,
        weekend: false,
        holiday: null,
        top: newMonth || parts.length <= 8 ? month(part.start) : "",
        bottom: unit === "week" && parts.length <= 8 ? String(Number(part.start.slice(8))) : "",
      };
    }),
  };
}

/** First and last segment that another leave touches, or null when it lies outside. */
export function placeIn(segments: Segment[], other: { start: string; end: string }): { from: number; to: number } | null {
  const hit = segments.flatMap((segment, index) => (other.start <= segment.end && other.end >= segment.start ? [index] : []));
  return hit.length ? { from: hit[0]!, to: hit.at(-1)! } : null;
}

/**
 * The colors of one bar: a lighter red over each part without working days, with hard edges, or undefined
 * when every part counts. `inset` is how far the bar stops short of its columns at each end, in pixels.
 */
export function barFill(counts: readonly boolean[], inset: readonly [number, number] = [3, 3]): string | undefined {
  if (counts.every(Boolean)) return undefined;
  const at = (index: number) => {
    const share = index / counts.length;
    return `calc(${+(share * 100).toFixed(3)}% + ${+(share * (inset[0] + inset[1]) - inset[0]).toFixed(2)}px)`;
  };
  const stops = counts.map((counted, index) => `var(--leave${counted ? "" : "-free"}) ${index === 0 ? "0" : at(index)} ${index === counts.length - 1 ? "100%" : at(index + 1)}`);
  return `linear-gradient(to right, ${stops.join(", ")})`;
}
