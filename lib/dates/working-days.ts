import { eachDate, weekday, type IsoDate } from "./iso";

/** The weekdays someone works, as ISO numbers in order: "12345" is Monday to Friday. */
export const FULL_WEEK = "12345";
export const WEEKDAYS_PATTERN = /^(?=.)1?2?3?4?5?6?7?$/;

export const isWorkday = (date: IsoDate, weekdays: string = FULL_WEEK): boolean => weekdays.includes(String(weekday(date) || 7));

/** Leave that starts in the middle of its first day, or ends in the middle of its last. */
export type HalfDays = { startsAtNoon?: boolean; endsAtNoon?: boolean };

export type WorkingDayCount = {
  /** Whole or half days. */
  days: number;
  /** Dates on which the person does not work. For most people these are weekends. */
  excludedWeekends: number;
  /** Holidays that fall on a working day inside the range (a holiday on a day off is not listed). */
  excludedHolidays: IsoDate[];
};

/**
 * The only place leave days are counted: the dates in `start..end`, both included, on which the
 * person works and which are not company holidays. A half first or last day counts as half.
 * A holiday on a day off is counted once, as a day off.
 */
export function countWorkingDays(start: IsoDate, end: IsoDate, holidays: ReadonlySet<IsoDate>, { weekdays = FULL_WEEK, startsAtNoon = false, endsAtNoon = false }: HalfDays & { weekdays?: string } = {}): WorkingDayCount {
  let days = 0;
  let excludedWeekends = 0;
  const excludedHolidays: IsoDate[] = [];
  for (const date of eachDate(start, end)) {
    if (!isWorkday(date, weekdays)) excludedWeekends += 1;
    else if (holidays.has(date)) excludedHolidays.push(date);
    else days += 1 - (startsAtNoon && date === start ? 0.5 : 0) - (endsAtNoon && date === end ? 0.5 : 0);
  }
  return { days, excludedWeekends, excludedHolidays };
}

/** The dates that count towards a request, in order. */
export function workingDates(start: IsoDate, end: IsoDate, holidays: ReadonlySet<IsoDate>, weekdays: string = FULL_WEEK): IsoDate[] {
  return [...eachDate(start, end)].filter((date) => isWorkday(date, weekdays) && !holidays.has(date));
}
