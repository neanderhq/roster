import { describe, expect, it } from "vitest";
import { leaveYearsFrom } from "../../lib/years";

describe("leaveYearsFrom", () => {
  it("runs from next year back to the first year with data", () => {
    expect(leaveYearsFrom(2024, 2026)).toEqual([2027, 2026, 2025, 2024]);
    expect(leaveYearsFrom(null, 2026)).toEqual([2027, 2026]);
    expect(leaveYearsFrom(2027, 2026)).toEqual([2027, 2026]);
  });

  it("keeps the year in the address", () => {
    expect(leaveYearsFrom(2026, 2026, 2031)).toEqual([2031, 2027, 2026]);
    expect(leaveYearsFrom(2026, 2026, 2020)).toEqual([2027, 2026, 2020]);
  });
});
