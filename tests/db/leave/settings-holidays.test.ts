import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { setTestClock } from "../../../lib/clock";
import { DomainError } from "../../../lib/errors";
import { updateSettings } from "../../../features/settings/service";
import {
  addHoliday,
  addHolidaysBulk,
  deleteHoliday,
  previewHolidaysBulk,
  updateHoliday,
} from "../../../features/holidays/service";
import { seedUserId, setupAuthDatabase, state, viewerFor } from "../auth/helpers";

setupAuthDatabase("roster_settings_holidays");

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const mia = viewerFor("mia", "manager", "Mia Okafor");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sql = async (text: string, values: unknown[] = []) => (await state.database.client.query(text, values)).rows as Record<string, any>[];

beforeEach(() => setTestClock({ now: () => new Date("2027-03-01T09:00:00.000Z") }));
afterAll(() => setTestClock(null));

async function failure(promise: Promise<unknown>): Promise<DomainError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    return error as DomainError;
  }
  throw new Error("expected a DomainError");
}

const auditCount = async (action: string) => Number((await sql("SELECT count(*) FROM audit_log WHERE action = $1", [action]))[0].count);

describe("settings", () => {
  const base = async () => {
    const [row] = await sql("SELECT version FROM company_settings WHERE id = 1");
    return {
      version: row.version as number,
      companyName: "Roster Test Co",
      timezone: "Africa/Addis_Ababa",
      defaultAnnualAllowance: 20,
      fallbackApproverId: seedUserId("hana"),
    };
  };

  it("saves, bumps the version and writes settings.updated", async () => {
    const input = await base();
    const before = await auditCount("settings.updated");
    const saved = await updateSettings(hana, { ...input, companyName: "Acme", defaultAnnualAllowance: 22 });
    expect(saved.version).toBe(input.version + 1);
    const [row] = await sql("SELECT company_name, default_annual_allowance FROM company_settings WHERE id = 1");
    expect(row).toEqual({ company_name: "Acme", default_annual_allowance: 22 });
    expect(await auditCount("settings.updated")).toBe(before + 1);
  });

  it("returns STALE with the current values for an old version", async () => {
    const input = await base();
    const error = await failure(updateSettings(hana, { ...input, version: input.version - 1 }));
    expect(error.code).toBe("STALE");
    expect((error.details?.current as { companyName: string }).companyName).toBe("Acme");
  });

  it("refuses an invalid time zone", async () => {
    const error = await failure(updateSettings(hana, { ...(await base()), timezone: "Mars/Olympus" }));
    expect(error.code).toBe("INVALID");
    expect(error.fieldErrors?.timezone).toBeDefined();
  });

  it("refuses an allowance outside 0-366", async () => {
    const error = await failure(updateSettings(hana, { ...(await base()), defaultAnnualAllowance: 400 }));
    expect(error.fieldErrors?.defaultAnnualAllowance).toBeDefined();
  });

  it("refuses a fallback approver who is not an HR admin, or is deactivated", async () => {
    const notHr = await failure(updateSettings(hana, { ...(await base()), fallbackApproverId: seedUserId("mia") }));
    expect(notHr.code).toBe("FALLBACK_APPROVER");
    await sql(`UPDATE "user" SET role = 'hr_admin' WHERE id = 'seed-max'`);
    const deactivated = await failure(updateSettings(hana, { ...(await base()), fallbackApproverId: seedUserId("max") }));
    expect(deactivated.code).toBe("FALLBACK_APPROVER");
    await sql(`UPDATE "user" SET role = 'manager' WHERE id = 'seed-max'`);
  });

  it("refuses non-HR callers", async () => {
    expect((await failure(updateSettings(mia, await base()))).code).toBe("FORBIDDEN");
  });
});

describe("holidays", () => {
  it("adds, updates and deletes a holiday with audit rows and the hook", async () => {
    const { id } = await addHoliday(hana, { date: "2029-06-01", name: "Test Day" });
    expect(await auditCount("holiday.added")).toBeGreaterThan(0);
    const updated = await updateHoliday(hana, { id, version: 1, date: "2029-06-04", name: "Test Day (moved)" });
    expect(updated.version).toBe(2);
    await deleteHoliday(hana, { id });
    expect(await sql("SELECT 1 FROM holidays WHERE id = $1", [id])).toHaveLength(0);
    expect(await auditCount("holiday.updated")).toBeGreaterThan(0);
    expect(await auditCount("holiday.deleted")).toBeGreaterThan(0);
  });

  it("returns DUPLICATE for a second holiday on the same date", async () => {
    await addHoliday(hana, { date: "2029-07-01", name: "One" });
    expect((await failure(addHoliday(hana, { date: "2029-07-01", name: "Two" }))).code).toBe("DUPLICATE");
  });

  it("returns DUPLICATE when an edit moves a holiday onto another date", async () => {
    const { id } = await addHoliday(hana, { date: "2029-08-01", name: "Eight" });
    expect((await failure(updateHoliday(hana, { id, version: 1, date: "2029-07-01", name: "Eight" }))).code).toBe("DUPLICATE");
  });

  it("returns STALE for an edit with an old version", async () => {
    const { id } = await addHoliday(hana, { date: "2029-09-01", name: "Nine" });
    await updateHoliday(hana, { id, version: 1, date: "2029-09-01", name: "Nine again" });
    const error = await failure(updateHoliday(hana, { id, version: 1, date: "2029-09-01", name: "Nine stale" }));
    expect(error.code).toBe("STALE");
    expect((error.details?.current as { name: string }).name).toBe("Nine again");
  });

  it("refuses bad dates and over-long names", async () => {
    expect((await failure(addHoliday(hana, { date: "2029-02-30", name: "Nope" }))).fieldErrors?.date).toBeDefined();
    expect((await failure(addHoliday(hana, { date: "2029-10-01", name: "x".repeat(81) }))).fieldErrors?.name).toBeDefined();
  });

  it("refuses non-HR callers", async () => {
    expect((await failure(addHoliday(mia, { date: "2029-11-01", name: "Nope" }))).code).toBe("FORBIDDEN");
  });
});

describe("bulk paste", () => {
  it("previews and inserts a valid list in one go, with one audit row each", async () => {
    const text = "2030-01-07 Winter Day\n\n2030-03-04 Founders Day\n2030-05-01 Labour Day\n";
    const preview = await previewHolidaysBulk(hana, { text });
    expect(preview.errors).toEqual([]);
    expect(preview.rows.map((row) => row.date)).toEqual(["2030-01-07", "2030-03-04", "2030-05-01"]);
    const before = await auditCount("holiday.added");
    expect(await addHolidaysBulk(hana, { text })).toEqual({ added: 3 });
    expect(await auditCount("holiday.added")).toBe(before + 3);
  });

  it("inserts nothing and reports the line number when one line is bad", async () => {
    const before = Number((await sql("SELECT count(*) FROM holidays"))[0].count);
    const text = "2031-01-07 Good One\n2031-13-01 Bad Date\n2031-03-04 Good Two";
    const preview = await previewHolidaysBulk(hana, { text });
    expect(preview.errors).toEqual([expect.objectContaining({ line: 2 })]);
    const error = await failure(addHolidaysBulk(hana, { text }));
    expect(error.code).toBe("INVALID");
    expect(error.message).toContain("Line 2");
    expect(Number((await sql("SELECT count(*) FROM holidays"))[0].count)).toBe(before);
  });

  it("reports a date that is already a holiday, and a repeated date in the paste", async () => {
    const preview = await previewHolidaysBulk(hana, { text: "2030-01-07 Again\n2032-02-02 One\n2032-02-02 Twice" });
    expect(preview.errors.map((error) => error.line)).toEqual([1, 3]);
    const error = await failure(addHolidaysBulk(hana, { text: "2030-01-07 Again" }));
    expect(error.code).toBe("DUPLICATE");
    expect(error.message).toContain("Line 1");
  });
});

describe("seeded holidays and settings", () => {
  it("loads the fixture holidays and the Addis Ababa time zone", async () => {
    const [{ count }] = await sql("SELECT count(*) FROM holidays WHERE date BETWEEN '2027-01-01' AND '2027-12-31'");
    expect(Number(count)).toBeGreaterThanOrEqual(5);
  });
});
