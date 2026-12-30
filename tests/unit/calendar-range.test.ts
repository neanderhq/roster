import { describe, expect, it } from "vitest";
import { rangeDays, rangeTitle, rememberedRange, shiftRange, switchRange } from "../../features/calendar/range";
import type { IsoDate } from "../../lib/dates/iso";

const d = (value: string) => value as IsoDate;

describe("the days shown", () => {
  it("starts weeks on Monday and three days on the day itself", () => {
    expect(rangeDays("1w", d("2026-12-31"))).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
    expect(rangeDays("3d", d("2026-12-31"))).toEqual(["2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(rangeDays("2w", d("2027-01-03"))).toHaveLength(14);
  });

  it("moves by one range", () => {
    expect(shiftRange("3d", d("2026-12-31"), 1)).toBe("2027-01-03");
    expect(shiftRange("2w", d("2026-12-28"), -1)).toBe("2026-12-14");
  });

  it("keeps today in view when the range changes, and the place when it is elsewhere", () => {
    expect(switchRange("3d", rangeDays("1w", d("2026-12-28")), d("2026-12-30"))).toBe("2026-12-30");
    expect(switchRange("3d", rangeDays("1w", d("2027-02-01")), d("2026-12-30"))).toBe("2027-02-01");
    expect(switchRange("2w", rangeDays("3d", d("2027-02-04")), d("2026-12-30"))).toBe("2027-02-01");
  });

  it("names the range", () => {
    expect(rangeTitle(d("2026-12-28"), d("2027-01-03"))).toBe("28 Dec 2026 – 3 Jan 2027");
    expect(rangeTitle(d("2027-01-25"), d("2027-02-07"))).toBe("25 Jan – 7 Feb 2027");
    expect(rangeTitle(d("2027-01-04"), d("2027-01-10"))).toBe("4 – 10 Jan 2027");
  });

  it("remembers only the viewer's own choice", () => {
    expect(rememberedRange("ana|2w", "ana")).toBe("2w");
    expect(rememberedRange("ana|2w", "ben")).toBeNull();
    expect(rememberedRange("ana|year", "ana")).toBeNull();
  });
});
