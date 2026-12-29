import { describe, expect, it } from "vitest";
import { changeDefault, defaultFor, partYear, type DefaultAllowance } from "../../lib/allowance";

const start: DefaultAllowance = { defaultAnnualAllowance: 20, allowanceHistory: [] };
const years = (settings: DefaultAllowance) => [2025, 2026, 2027, 2028].map((year) => defaultFor(settings, year));

describe("the company default for each leave year", () => {
  it("is the same for every year until it changes", () => expect(years(start)).toEqual([20, 20, 20, 20]));

  it("changes from the next year, or from this one, and leaves earlier years alone", () => {
    expect(years(changeDefault(start, 24, 2027))).toEqual([20, 20, 24, 24]);
    expect(years(changeDefault(start, 24, 2026))).toEqual([20, 24, 24, 24]);
  });

  it("replaces a change that has not started yet", () => {
    const planned = changeDefault(start, 24, 2027);
    expect(years(changeDefault(planned, 25, 2027))).toEqual([20, 20, 25, 25]);
    expect(years(changeDefault(planned, 24, 2026))).toEqual([20, 24, 24, 24]);
  });

  it("keeps each step over several years", () => {
    const twice = changeDefault(changeDefault(start, 22, 2026), 25, 2028);
    expect(years(twice)).toEqual([20, 22, 22, 25]);
  });
});

describe("the allowance in the year someone starts", () => {
  it("is a twelfth for each month from the first one on, rounded up to a half day", () => {
    expect(partYear(20, 2027, "2027-07-15")).toBe(10);
    expect(partYear(20, 2027, "2027-01-04")).toBe(20);
    expect(partYear(20, 2027, "2027-12-31")).toBe(2);
    expect(partYear(25, 2027, "2027-10-01")).toBe(6.5);
  });

  it("is nothing before that year and whole after it, or when no first day is known", () => {
    expect(partYear(20, 2026, "2027-07-15")).toBe(0);
    expect(partYear(20, 2028, "2027-07-15")).toBe(20);
    expect(partYear(20, 2027, null)).toBe(20);
  });
});
