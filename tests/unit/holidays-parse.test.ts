import { describe, expect, it } from "vitest";
import { MAX_LINES, parseHolidays, type DayOrder } from "@/features/holidays/parse";

const read = (text: string, order?: DayOrder) => parseHolidays(text, { order, lastYear: 2027 });
const both = [["2027-01-07", "Christmas"], ["2027-12-25", "Second, with comma"]];
const pairs = (text: string, order?: DayOrder) => read(text, order).entries.map((entry) => [entry.date, entry.name]);

describe("reading a holiday file", () => {
  it.each([
    ["comma with header", 'date,name\n2027-01-07,Christmas\n2027-12-25,"Second, with comma"\n'],
    ["semicolon, BOM and Windows lines", "﻿Date;Name\r\n2027-01-07;Christmas\r\n2027-12-25;Second, with comma\r\n"],
    ["tabs without a header", "2027-01-07\tChristmas\n2027-12-25\tSecond, with comma"],
    ["name first", 'Holiday,Date\nChristmas,2027-01-07\n"Second, with comma",2027-12-25'],
    ["name first without a header", 'Christmas,2027-01-07\n"Second, with comma",2027-12-25'],
    ["a pasted list", "2027-01-07 Christmas\n\n2027-12-25 Second, with comma"],
    ["Excel's separator line", 'sep=;\ndate;name\n2027-01-07;Christmas\n2027-12-25;Second, with comma'],
    ["Excel dates", 'date,name\n7-Jan-27,Christmas\n25/12/2027,"Second, with comma"'],
    ["written dates in a list", "7 January 2027 Christmas\nDec 25, 2027 Second, with comma"],
    ["midnight and dots", 'date;name\n2027-01-07 00:00:00;Christmas\n25.12.2027;Second, with comma'],
  ])("reads %s", (_, text) => {
    expect(read(text).errors).toEqual([]);
    expect(read(text).ask).toBeNull();
    expect(pairs(text)).toEqual(both);
  });

  it("asks once when a date can be read both ways, and follows the answer", () => {
    const text = "date,name\n03/04/2027,Spring\n05/06/2027,Summer";
    expect(read(text).ask).toBe("03/04/2027");
    expect(pairs(text, "day")).toEqual([["2027-04-03", "Spring"], ["2027-06-05", "Summer"]]);
    expect(pairs(text, "month")).toEqual([["2027-03-04", "Spring"], ["2027-05-06", "Summer"]]);
    expect(read("date,name\n03/03/2027,Same").ask).toBeNull();
  });

  it("does not ask when another date in the file settles it", () => {
    expect(read("date,name\n03/04/2027,Spring\n12/25/2027,Winter")).toMatchObject({ ask: null, entries: [{ date: "2027-03-04" }, { date: "2027-12-25" }] });
  });

  it("names the line and the reason of every problem", () => {
    const text = `date,name\n2027-02-30,Never\n2027-05-01,\n2028-01-01,Later\n2027-06-01,One\n2027-06-01,Two\n,Nothing\n2027-07-01,${"x".repeat(81)}`;
    expect(read(text).errors.map((error) => [error.line, error.message])).toEqual([
      [2, "“2027-02-30” is not a real date"],
      [3, "The name is missing"],
      [4, "Only up to 2027"],
      [6, "The same date is already on line 5"],
      [7, "The date is missing"],
      [8, "The name must be 80 characters or fewer"],
    ]);
  });

  it("counts lines inside quoted cells and refuses very long lists", () => {
    expect(read('date,name\n2027-01-07,"Two\nlines"\nwrong,Name').errors[0]!.line).toBe(4);
    expect(read(Array.from({ length: MAX_LINES + 1 }, (_, i) => `2027-01-01 Day ${i}`).join("\n")).errors).toHaveLength(1);
    expect(read("").entries).toEqual([]);
  });
});
