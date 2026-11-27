import { describe, expect, it } from "vitest";
import { addDays, compare, daysBetween, eachDate, parseIsoDate, weekday, type IsoDate } from "@/lib/dates/iso";

const d = (value: string) => value as IsoDate;

describe("parseIsoDate", () => {
  it("accepts real dates, including 29 February in a leap year", () => {
    expect(parseIsoDate("2027-03-01")).toBe("2027-03-01");
    expect(parseIsoDate("2028-02-29")).toBe("2028-02-29");
  });

  it.each(["2027-02-29", "2027-13-01", "2027-00-10", "2027-04-31", "2027-1-1", "27-01-01", "2027-01-01T00:00", "", " 2027-01-01"])(
    "rejects %j",
    (value) => expect(parseIsoDate(value)).toBeNull(),
  );

  it("rejects values that are not strings", () => {
    expect(parseIsoDate(20270101)).toBeNull();
    expect(parseIsoDate(null)).toBeNull();
    expect(parseIsoDate(undefined)).toBeNull();
  });
});

describe("date arithmetic", () => {
  it("adds and subtracts days across month, year and leap boundaries", () => {
    expect(addDays(d("2027-01-31"), 1)).toBe("2027-02-01");
    expect(addDays(d("2027-12-31"), 1)).toBe("2028-01-01");
    expect(addDays(d("2028-02-28"), 1)).toBe("2028-02-29");
    expect(addDays(d("2027-03-01"), -1)).toBe("2027-02-28");
  });

  it("returns weekdays in UTC (0 = Sunday)", () => {
    expect(weekday(d("2027-03-01"))).toBe(1); // Monday
    expect(weekday(d("2027-05-01"))).toBe(6); // Saturday
    expect(weekday(d("2027-05-02"))).toBe(0); // Sunday
  });

  it("compares and counts days between dates", () => {
    expect(compare(d("2027-01-01"), d("2027-01-02"))).toBe(-1);
    expect(compare(d("2027-01-02"), d("2027-01-02"))).toBe(0);
    expect(compare(d("2027-01-03"), d("2027-01-02"))).toBe(1);
    expect(daysBetween(d("2027-02-27"), d("2027-03-02"))).toBe(3);
  });

  it("walks every date, inclusive, and yields nothing for a reversed range", () => {
    expect([...eachDate(d("2027-02-27"), d("2027-03-02"))]).toEqual(["2027-02-27", "2027-02-28", "2027-03-01", "2027-03-02"]);
    expect([...eachDate(d("2027-03-02"), d("2027-03-02"))]).toEqual(["2027-03-02"]);
    expect([...eachDate(d("2027-03-03"), d("2027-03-02"))]).toEqual([]);
  });
});
