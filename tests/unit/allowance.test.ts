import { describe, expect, it } from "vitest";
import { changeDefault, defaultFor, type DefaultAllowance } from "../../lib/allowance";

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
