import { describe, expect, it } from "vitest";
import { csvCell, csvLine, parseCsv } from "@/lib/csv";

describe("csv cells", () => {
  it("guards anything a spreadsheet could run as a formula", () => {
    for (const text of ["=1+1", "+1", "-1", "@SUM(A1)", "\tcmd", "\rcmd"]) expect(csvCell(text).replace(/^"|"$/g, "")).toMatch(/^'/);
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
  });

  it("writes numbers as numbers and leaves ordinary text alone", () => {
    expect(csvCell(-3)).toBe("-3");
    expect(csvCell(12)).toBe("12");
    expect(csvCell("Ana Silva")).toBe("Ana Silva");
    expect(csvCell(null)).toBe("");
  });

  it("quotes commas, quotes and line breaks and reads them back", () => {
    const line = csvLine(["a,b", 'say "hi"', "two\nlines", 5]);
    expect(parseCsv(line)).toEqual([["a,b", 'say "hi"', "two\nlines", "5"]]);
  });
});
