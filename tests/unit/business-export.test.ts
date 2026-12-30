import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { COMPANY_SETTINGS_SQL, decodeCell, encodeCell, EXCLUDED_TABLES, EXPORT_FILES } from "@/features/export/files";
import { csvLine, parseCsv } from "@/lib/csv";

describe("business export files", () => {
  it("never reads an excluded table", () => {
    const pattern = new RegExp(`\\b(${EXCLUDED_TABLES.join("|")})\\b`, "i");
    for (const query of [COMPANY_SETTINGS_SQL, ...EXPORT_FILES.map((file) => file.sql)]) expect(query).not.toMatch(pattern);
  });

  it("lists the files of the export format in restore order", () => {
    expect(EXPORT_FILES.map((file) => file.name)).toEqual([
      "departments.csv",
      "staff.csv",
      "staff_pictures.csv",
      "holidays.csv",
      "entitlements.csv",
      "balance_adjustments.csv",
      "leave_requests.csv",
      "leave_request_events.csv",
      "balances_summary.csv",
      "audit_log.csv",
    ]);
  });

  it("restores every text value exactly, including formula-looking and apostrophe text", () => {
    fc.assert(
      fc.property(fc.array(fc.oneof(fc.string({ minLength: 1 }), fc.constantFrom("=1+1", "-3", "'quoted", "''", "@x", "a,b", 'say "hi"', "line\r\nbreak")), { minLength: 1 }), (values) => {
        const [row] = parseCsv(csvLine(values.map(encodeCell)));
        expect(row!.map(decodeCell)).toEqual(values);
      }),
    );
  });

  it("writes null as an empty cell that restores as null, and numbers and JSON as text", () => {
    expect(encodeCell(null)).toBeNull();
    expect(decodeCell("")).toBeNull();
    expect(encodeCell(-1)).toBe(-1);
    expect(encodeCell({ a: 1 })).toBe('{"a":1}');
    expect(encodeCell(true)).toBe("true");
  });
});
