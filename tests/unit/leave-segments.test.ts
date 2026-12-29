import { describe, expect, it } from "vitest";
import { leaveSegments, placeIn, barFill } from "@/features/calendar/segments";
import type { IsoDate } from "@/lib/dates/iso";

const cut = (start: string, end: string, holidays: Record<string, string> = {}) => leaveSegments(start as IsoDate, end as IsoDate, holidays)!;
const total = (view: ReturnType<typeof cut>) => view.segments.reduce((sum, segment) => sum + (segment.inside ? segment.days : 0), 0);

describe("one leave cut into segments", () => {
  it("shows a single day with the day before and after", () => {
    const view = cut("2027-01-06", "2027-01-06");
    expect(view.unit).toBe("day");
    expect(view.segments.map((segment) => [segment.top, segment.bottom, segment.inside])).toEqual([["Tue", "5", false], ["Wed", "6", true], ["Thu", "7", false]]);
  });

  it("does not count weekends and names holidays", () => {
    const view = cut("2027-01-01", "2027-01-08", { "2027-01-01": "New Year" });
    expect(view.segments[1]).toMatchObject({ holiday: "New Year", days: 0, inside: true });
    expect(view.segments.filter((segment) => segment.inside && segment.weekend)).toHaveLength(2);
    expect(total(view)).toBe(5);
  });

  it("keeps two weeks as days and groups anything longer by week", () => {
    expect(cut("2027-02-01", "2027-02-14").unit).toBe("day");
    const weeks = cut("2027-02-03", "2027-02-24", { "2027-02-15": "Closed" });
    expect(weeks.unit).toBe("week");
    expect(weeks.segments.map((segment) => segment.days)).toEqual([3, 5, 4, 3]);
    expect(weeks.segments.map((segment) => segment.start)).toEqual(["2027-02-03", "2027-02-08", "2027-02-15", "2027-02-22"]);
  });

  it("draws a quarter in weeks, half a year and a whole one in months, and crosses New Year", () => {
    const half = cut("2027-01-04", "2027-07-02");
    expect(cut("2027-01-04", "2027-04-02").unit).toBe("week");
    expect(half.unit).toBe("month");
    expect(total(half)).toBe(130);
    const year = cut("2027-01-01", "2027-12-31");
    expect(year.unit).toBe("month");
    expect(year.segments).toHaveLength(12);
    expect(year.segments.map((segment) => segment.end.slice(5)).slice(0, 3)).toEqual(["01-31", "02-28", "03-31"]);
    expect(cut("2026-12-28", "2027-01-05").segments.map((segment) => segment.bottom)).toContain("1");
  });

  it("draws nothing for an end before the start", () => {
    expect(leaveSegments("2027-01-06" as IsoDate, "2027-01-05" as IsoDate, {})).toBeNull();
  });

  it("places other leave, cut at the edges", () => {
    const { segments } = cut("2027-01-06", "2027-01-08");
    expect(placeIn(segments, { start: "2027-01-01", end: "2027-01-05" })).toEqual({ from: 0, to: 0 });
    expect(placeIn(segments, { start: "2027-01-08", end: "2027-02-05" })).toEqual({ from: 3, to: 4 });
    expect(placeIn(segments, { start: "2027-01-20", end: "2027-01-21" })).toBeNull();
  });
});

it("colors the days of a bar that do not count, with hard edges", () => {
  expect(barFill([true, true])).toBeUndefined();
  expect(barFill([true, false])).toBe("linear-gradient(to right, var(--leave) 0 calc(50% + 0px), var(--leave-free) calc(50% + 0px) 100%)");
  expect(barFill([false, true, true, true], [0, 3])).toContain("var(--leave-free) 0 calc(25% + 0.75px), var(--leave) calc(25% + 0.75px)");
});
