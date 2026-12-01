import { describe, expect, it } from "vitest";
import type { IsoDate } from "@/lib/dates/iso";
import { leaveYear, sameLeaveYear, yearBounds } from "@/lib/dates/leave-year";
import { today } from "@/lib/dates/today";
import { fixedClock } from "@/lib/clock";

const d = (value: string) => value as IsoDate;

describe("leave year", () => {
  it("is the calendar year", () => {
    expect(leaveYear(d("2027-12-31"))).toBe(2027);
    expect(sameLeaveYear(d("2027-12-31"), d("2027-01-01"))).toBe(true);
    expect(sameLeaveYear(d("2027-12-31"), d("2028-01-01"))).toBe(false);
  });

  it("has bounds from 1 January to 31 December", () => {
    expect(yearBounds(2028)).toEqual({ start: "2028-01-01", end: "2028-12-31" });
  });
});

describe("today", () => {
  const clock = fixedClock("2027-02-01T21:30:00Z");

  it("rolls over to the next day in UTC+3", () => {
    expect(today("Africa/Addis_Ababa", clock)).toBe("2027-02-02");
  });

  it("stays on the same day in UTC", () => {
    expect(today("UTC", clock)).toBe("2027-02-01");
  });

  it("goes back a day west of UTC", () => {
    expect(today("America/Los_Angeles", fixedClock("2027-02-01T05:00:00Z"))).toBe("2027-01-31");
  });
});
