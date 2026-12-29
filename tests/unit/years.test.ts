import { describe, expect, it } from "vitest";
import { leaveYearsFrom, pickYear, startYear } from "../../lib/years";

describe("leaveYearsFrom", () => {
  it("runs from next year back to the first year with data", () => {
    expect(leaveYearsFrom(2024, 2026)).toEqual([2027, 2026, 2025, 2024]);
    expect(leaveYearsFrom(null, 2026)).toEqual([2027, 2026]);
    expect(leaveYearsFrom(2027, 2026)).toEqual([2027, 2026]);
  });

  it("ends with next year, also when the address asks for more", () => {
    expect(pickYear("2027", 2026)).toBe(2027);
    expect(pickYear("2028", 2026)).toBe(2026);
    expect(pickYear("2024", 2026)).toBe(2024);
    for (const wrong of [undefined, "", "abc", "2026.5"]) expect(pickYear(wrong, 2026)).toBe(2026);
    expect(leaveYearsFrom(2026, 2026, 2031)).toEqual([2027, 2026]);
  });

  it("keeps the year in the address", () => {
    expect(leaveYearsFrom(2026, 2026, 2020)).toEqual([2027, 2026, 2020]);
  });
});

it("starts a person's list on this year, or on the nearest one with something in it", () => {
  expect(startYear([], 2026)).toBe(2026);
  expect(startYear([2027, 2026], 2026)).toBe(2026);
  expect(startYear([2027, 2024], 2026)).toBe(2027);
  expect(startYear([2024, 2025], 2026)).toBe(2025);
  expect(pickYear(undefined, 2026, 2027)).toBe(2027);
  expect(pickYear("2026", 2026, 2027)).toBe(2026);
});
