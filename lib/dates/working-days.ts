import { eachDate, isWeekend, type IsoDate } from "./iso";

export type WorkingDayCount = {
  days: number;
  excludedWeekends: number;
  /** Holidays that fall on a working day inside the range (a holiday on a weekend is not listed). */
  excludedHolidays: IsoDate[];
};

/**
 * The only place leave days are counted: Monday to Friday dates in `start..end`, both
 * included, that are not company holidays. A holiday on a weekend is counted once, as a weekend.
 */
export function countWorkingDays(start: IsoDate, end: IsoDate, holidays: ReadonlySet<IsoDate>): WorkingDayCount {
  let days = 0;
  let excludedWeekends = 0;
  const excludedHolidays: IsoDate[] = [];
  for (const date of eachDate(start, end)) {
    if (isWeekend(date)) excludedWeekends += 1;
    else if (holidays.has(date)) excludedHolidays.push(date);
    else days += 1;
  }
  return { days, excludedWeekends, excludedHolidays };
}

/** The dates that count towards a request, in order. */
export function workingDates(start: IsoDate, end: IsoDate, holidays: ReadonlySet<IsoDate>): IsoDate[] {
  return [...eachDate(start, end)].filter((date) => !isWeekend(date) && !holidays.has(date));
}
