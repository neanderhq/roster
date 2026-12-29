import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays, parseIsoDate, type IsoDate } from "@/lib/dates/iso";
import { countWorkingDays, workingDates } from "@/lib/dates/working-days";

const d = (value: string) => value as IsoDate;
const HOLIDAYS: ReadonlySet<IsoDate> = new Set(["2027-01-07", "2027-03-02", "2027-04-30", "2027-05-05", "2027-09-27"].map(d));

describe("countWorkingDays with the 2027 fixture holidays", () => {
  it.each([
    ["2027-03-01", "2027-03-05", 4],
    ["2027-04-12", "2027-04-14", 3],
    ["2027-06-07", "2027-06-11", 5],
    ["2027-05-14", "2027-05-17", 2],
    ["2027-05-13", "2027-05-17", 3],
    ["2027-07-05", "2027-07-09", 5],
    ["2027-08-02", "2027-08-03", 2],
    ["2027-10-04", "2027-10-07", 4],
    ["2027-05-01", "2027-05-02", 0],
    ["2027-04-30", "2027-04-30", 0],
    ["2027-09-27", "2027-10-01", 4],
    ["2027-02-01", "2027-02-01", 1],
  ])("%s to %s is %i days", (start, end, expected) => {
    expect(countWorkingDays(d(start), d(end), HOLIDAYS).days).toBe(expected);
  });

  it("explains what was left out", () => {
    expect(countWorkingDays(d("2027-03-01"), d("2027-03-05"), HOLIDAYS)).toEqual({
      days: 4,
      excludedWeekends: 0,
      excludedHolidays: ["2027-03-02"],
    });
    expect(countWorkingDays(d("2027-05-14"), d("2027-05-17"), HOLIDAYS)).toEqual({
      days: 2,
      excludedWeekends: 2,
      excludedHolidays: [],
    });
  });
});

describe("edge cases", () => {
  it("counts the leap day 2028-02-29 (a Tuesday)", () => {
    expect(countWorkingDays(d("2028-02-28"), d("2028-03-01"), new Set()).days).toBe(3);
    expect(countWorkingDays(d("2028-02-29"), d("2028-02-29"), new Set()).days).toBe(1);
  });

  it("does not subtract a holiday that falls on a weekend a second time", () => {
    const saturday = d("2027-05-01");
    const result = countWorkingDays(d("2027-04-30"), d("2027-05-03"), new Set([saturday]));
    expect(result).toEqual({ days: 2, excludedWeekends: 2, excludedHolidays: [] });
  });

  it("lists the dates that count", () => {
    expect(workingDates(d("2027-04-29"), d("2027-05-04"), HOLIDAYS)).toEqual(["2027-04-29", "2027-05-03", "2027-05-04"]);
  });

  it("returns zero for a reversed range", () => {
    expect(countWorkingDays(d("2027-03-05"), d("2027-03-01"), new Set()).days).toBe(0);
  });
});

describe("property: matches a day-by-day count", () => {
  const first = parseIsoDate("2026-01-01")!;
  const lastOffset = 3 * 365; // 2026-01-01 .. 2028-12-31 (about)
  const dateArb = fc.integer({ min: 0, max: lastOffset }).map((offset) => addDays(first, offset));

  it("agrees with a naive count for 1,000 random ranges and holiday sets", () => {
    fc.assert(
      fc.property(dateArb, fc.integer({ min: 0, max: 60 }), fc.array(dateArb, { maxLength: 30 }), (start, length, holidayDates) => {
        const end = addDays(start, length);
        const holidays = new Set(holidayDates);
        let naive = 0;
        for (let i = 0; i <= length; i += 1) {
          const day = addDays(start, i);
          const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
          if (weekday !== 0 && weekday !== 6 && !holidays.has(day)) naive += 1;
        }
        expect(countWorkingDays(start, end, holidays).days).toBe(naive);
        expect(workingDates(start, end, holidays)).toHaveLength(naive);
      }),
      { numRuns: 1000 },
    );
  });
});

describe("half days and working weekdays", () => {
  const none = new Set<IsoDate>();
  it.each([
    ["a morning", "2027-03-01", "2027-03-01", { endsAtNoon: true }, 0.5],
    ["an afternoon", "2027-03-01", "2027-03-01", { startsAtNoon: true }, 0.5],
    ["a week from midday to midday", "2027-03-01", "2027-03-05", { startsAtNoon: true, endsAtNoon: true }, 4],
    ["a half day on a day off", "2027-03-05", "2027-03-06", { endsAtNoon: true }, 1],
    ["a part-time week, Monday to Wednesday", "2027-03-01", "2027-03-07", { weekdays: "123" }, 3],
    ["a half day of a part-timer", "2027-03-03", "2027-03-05", { weekdays: "123", startsAtNoon: true }, 0.5],
    ["a Saturday worker", "2027-03-05", "2027-03-07", { weekdays: "67" }, 2],
  ])("counts %s", (_, start, end, options, expected) => {
    expect(countWorkingDays(d(start), d(end), none, options).days).toBe(expected);
  });
  it("counts a holiday on a day off as a day off", () => {
    expect(countWorkingDays(d("2027-03-04"), d("2027-03-04"), new Set([d("2027-03-04")]), { weekdays: "123" })).toEqual({ days: 0, excludedWeekends: 1, excludedHolidays: [] });
  });
});
