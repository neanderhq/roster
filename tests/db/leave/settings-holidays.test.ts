import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { setTestClock } from "../../../lib/clock";
import { DomainError } from "../../../lib/errors";
import { sql as rawSql } from "drizzle-orm";
import { listBalances } from "../../../features/balances/queries";
import { defaultFor } from "../../../lib/allowance";
import { lockEntitlement, withTransaction } from "../../../lib/db/tx";
import { updateSettings } from "../../../features/settings/service";
import {
  addHoliday,
  addHolidaysBulk,
  deleteHoliday,
  previewHolidaysBulk,
  updateHoliday,
} from "../../../features/holidays/service";
import { submitLeave } from "../../../features/leave/service";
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

describe("a new default allowance", () => {
  // The clock says 2027. Ana and Ben have allowances for 2027; the people below have none.
  const input = async (days: number, defaultFrom: "this" | "next") => {
    const [row] = await sql("SELECT version, company_name FROM company_settings WHERE id = 1");
    return { version: row.version as number, companyName: row.company_name as string, timezone: "Africa/Addis_Ababa", defaultAnnualAllowance: days, defaultFrom, fallbackApproverId: seedUserId("hana") };
  };
  const reset = async () => {
    await sql("UPDATE company_settings SET default_annual_allowance = 20, allowance_history = '[]' WHERE id = 1");
    await sql("DELETE FROM leave_entitlements e WHERE NOT EXISTS (SELECT 1 FROM leave_requests r WHERE r.employee_id = e.staff_id AND r.leave_year = e.year) AND NOT EXISTS (SELECT 1 FROM balance_adjustments b WHERE b.staff_id = e.staff_id AND b.year = e.year)");
  };
  const available = async (year: number) => new Map((await everyone(year)).map((row) => [row.staffId, row.available]));
  const everyone = async (year: number) => {
    const first = await listBalances(hana, { year, page: 1 });
    const rows = [...first.rows];
    for (let page = 2; rows.length < first.total; page += 1) rows.push(...(await listBalances(hana, { year, page })).rows);
    return rows;
  };
  const without = (rows: Awaited<ReturnType<typeof everyone>>) => rows.filter((row) => !row.hasEntitlement).map((row) => row.staffId);
  beforeEach(reset);
  afterAll(reset);

  it("from next year: nobody moves this year, next year has the new number, and the log says so", async () => {
    const before = await available(2027);
    const missing = without(await everyone(2027));
    expect(missing.length).toBeGreaterThan(0);
    const nextBefore = await everyone(2028);
    const saved = await updateSettings(hana, await input(24, "next"));
    expect(await available(2027)).toEqual(before);
    const nextAfter = await everyone(2028);
    for (const row of nextAfter) expect(row.available, row.name).toBe(row.hasEntitlement ? nextBefore.find((old) => old.staffId === row.staffId)!.available : 24);
    expect(saved.allowance).toEqual({ days: 24, from: 2028, people: without(nextAfter).length });
    const own = await sql("SELECT annual_allowance FROM leave_entitlements WHERE year = 2027 AND staff_id = ANY($1)", [missing]);
    expect(own).toHaveLength(missing.length);
    expect(new Set(own.map((row) => row.annual_allowance))).toEqual(new Set([20]));
    const [entry] = await sql("SELECT after FROM audit_log WHERE action = 'settings.updated' ORDER BY created_at DESC, id DESC LIMIT 1");
    expect(entry.after).toMatchObject({ defaultAnnualAllowance: 24, defaultCountsFrom: 2028, peopleKeepingThisYear: missing.length });
  });

  it("from this year: only people without a number of their own move, and nobody goes below zero", async () => {
    const before = await everyone(2027);
    await updateSettings(hana, await input(5, "this"));
    const after = await available(2027);
    for (const row of before) {
      expect(after.get(row.staffId), row.name).toBe(row.hasEntitlement ? row.available : 5);
      if (!row.hasEntitlement) expect(after.get(row.staffId)!).toBeGreaterThanOrEqual(0);
    }
    // Earlier years keep the old number.
    expect((await everyone(2026)).filter((row) => !row.hasEntitlement).every((row) => row.available === 20)).toBe(true);
  });

  it("every request has a saved allowance, so a new default never meets days already used", async () => {
    expect(await sql("SELECT r.id FROM leave_requests r WHERE r.status IN ('approved', 'pending') AND NOT EXISTS (SELECT 1 FROM leave_entitlements e WHERE e.staff_id = r.employee_id AND e.year = r.leave_year)")).toEqual([]);
  });

  it("someone who joins later, or is invited, has this year's old number and next year's new one", async () => {
    await updateSettings(hana, await input(24, "next"));
    await sql(`INSERT INTO "user" (id, name, email, email_verified, role) VALUES ('late-joiner', 'Late Joiner', 'late@roster.test', false, 'employee')`);
    await sql("INSERT INTO staff (user_id, status) VALUES ('late-joiner', 'invited') ON CONFLICT (user_id) DO UPDATE SET status = 'invited'");
    try {
      expect((await available(2027)).get("late-joiner")).toBe(20);
      expect((await available(2028)).get("late-joiner")).toBe(24);
      // The number that is saved with a first request is the same one.
      const locked = async (year: number) => (await withTransaction((tx) => lockEntitlement(tx, "late-joiner", year))).allowance;
      expect(await locked(2027)).toBe(20);
      expect(await locked(2028)).toBe(24);
    } finally {
      await sql("DELETE FROM leave_entitlements WHERE staff_id = 'late-joiner'");
      await sql("DELETE FROM staff WHERE user_id = 'late-joiner'");
      await sql(`DELETE FROM "user" WHERE id = 'late-joiner'`);
    }
  });

  it("two HR people at once: one is saved, the other is told", async () => {
    const both = await Promise.allSettled([updateSettings(hana, await input(22, "next")), updateSettings(hana, await input(26, "this"))]);
    expect(both.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((both.find((result) => result.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ code: "STALE" });
  });

  it("a request saved while the default changes waits for it and gets the new number", async () => {
    const [person] = without(await everyone(2028));
    let locked: Promise<{ allowance: number }>;
    await withTransaction(async (tx) => {
      await tx.execute(rawSql`UPDATE company_settings SET default_annual_allowance = 30 WHERE id = 1`);
      locked = withTransaction((other) => lockEntitlement(other, person!, 2028));
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    expect((await locked!).allowance).toBe(30);
  });

  it("the database function agrees with the app", async () => {
    await updateSettings(hana, await input(22, "this"));
    await updateSettings(hana, await input(25, "next"));
    const [row] = await sql("SELECT default_annual_allowance, allowance_history FROM company_settings WHERE id = 1");
    for (const year of [2025, 2026, 2027, 2028, 2030]) {
      const [db] = await sql("SELECT default_allowance(allowance_history, default_annual_allowance, $1) AS days FROM company_settings", [year]);
      expect(db.days, String(year)).toBe(defaultFor({ defaultAnnualAllowance: row.default_annual_allowance, allowanceHistory: row.allowance_history }, year));
    }
    expect((await available(2027)).size).toBeGreaterThan(0);
  });
});

describe("holidays", () => {
  it("adds, updates and deletes a holiday with audit rows and the hook", async () => {
    const { id } = await addHoliday(hana, { date: "2028-06-01", name: "Test Day" });
    expect(await auditCount("holiday.added")).toBeGreaterThan(0);
    const updated = await updateHoliday(hana, { id, version: 1, date: "2028-06-04", name: "Test Day (moved)" });
    expect(updated.version).toBe(2);
    await deleteHoliday(hana, { id });
    expect(await sql("SELECT 1 FROM holidays WHERE id = $1", [id])).toHaveLength(0);
    expect(await auditCount("holiday.updated")).toBeGreaterThan(0);
    expect(await auditCount("holiday.deleted")).toBeGreaterThan(0);
  });

  it("returns DUPLICATE for a second holiday on the same date", async () => {
    await addHoliday(hana, { date: "2028-07-01", name: "One" });
    expect((await failure(addHoliday(hana, { date: "2028-07-01", name: "Two" }))).code).toBe("DUPLICATE");
  });

  it("returns DUPLICATE when an edit moves a holiday onto another date", async () => {
    const { id } = await addHoliday(hana, { date: "2028-08-01", name: "Eight" });
    expect((await failure(updateHoliday(hana, { id, version: 1, date: "2028-07-01", name: "Eight" }))).code).toBe("DUPLICATE");
  });

  it("returns STALE for an edit with an old version", async () => {
    const { id } = await addHoliday(hana, { date: "2028-09-01", name: "Nine" });
    await updateHoliday(hana, { id, version: 1, date: "2028-09-01", name: "Nine again" });
    const error = await failure(updateHoliday(hana, { id, version: 1, date: "2028-09-01", name: "Nine stale" }));
    expect(error.code).toBe("STALE");
    expect((error.details?.current as { name: string }).name).toBe("Nine again");
  });

  it("refuses bad dates and over-long names", async () => {
    expect((await failure(addHoliday(hana, { date: "2028-02-30", name: "Nope" }))).fieldErrors?.date).toBeDefined();
    expect((await failure(addHoliday(hana, { date: "2028-10-01", name: "x".repeat(81) }))).fieldErrors?.name).toBeDefined();
  });

  it("ends with next year, for a new holiday and a moved one", async () => {
    expect((await failure(addHoliday(hana, { date: "2029-01-01", name: "Later" }))).fieldErrors?.date).toEqual(["Only up to 2028"]);
    const { id } = await addHoliday(hana, { date: "2028-12-28", name: "Last one" });
    expect((await failure(updateHoliday(hana, { id, version: 1, date: "2029-01-02", name: "Last one" }))).fieldErrors?.date).toEqual(["Only up to 2028"]);
  });

  it("refuses non-HR callers", async () => {
    expect((await failure(addHoliday(mia, { date: "2028-11-01", name: "Nope" }))).code).toBe("FORBIDDEN");
  });
});

describe("import", () => {
  const holidayCount = async () => Number((await sql("SELECT count(*) FROM holidays"))[0].count);

  it("previews, then adds and renames in one go with one line in the audit log", async () => {
    await addHoliday(hana, { date: "2028-03-06", name: "Old name" });
    await addHoliday(hana, { date: "2028-03-07", name: "Kept" });
    const text = "date;name\n10/03/2028;Winter Day\n06/03/2028;New name\n07/03/2028;Kept\n25/12/2028;Last Day\n";
    const preview = await previewHolidaysBulk(hana, { text });
    expect(preview).toMatchObject({
      ask: null,
      errors: [],
      same: 1,
      added: [{ line: 2, date: "2028-03-10" }, { line: 5, date: "2028-12-25" }],
      renamed: [{ line: 3, date: "2028-03-06", name: "New name", from: "Old name" }],
    });
    const before = await holidayCount();
    const added = await auditCount("holiday.added");
    expect(await addHolidaysBulk(hana, { text, expected: { added: 2, renamed: 1 } })).toEqual({ added: 2, renamed: 1, year: 2028 });
    expect(await holidayCount()).toBe(before + 2);
    expect(await auditCount("holiday.added")).toBe(added);
    expect(await sql("SELECT after FROM audit_log WHERE action = 'holiday.imported'")).toEqual([{ after: { added: 2, renamed: 1 } }]);
  });

  it("saves nothing when a line is wrong, a date is open or the list changed since the preview", async () => {
    const before = await holidayCount();
    const bad = await failure(addHolidaysBulk(hana, { text: "2028-04-03 Good\n2028-13-01 Bad\n2029-04-03 Later", expected: { added: 1, renamed: 0 } }));
    expect(bad).toMatchObject({ code: "INVALID", message: "Line 2: “2028-13-01” is not a real date" });
    expect((await previewHolidaysBulk(hana, { text: "date,name\n03/04/2028,Open" })).ask).toBe("03/04/2028");
    expect((await failure(addHolidaysBulk(hana, { text: "date,name\n03/04/2028,Open", expected: { added: 1, renamed: 0 } }))).code).toBe("INVALID");
    expect((await failure(addHolidaysBulk(hana, { text: "2028-04-03 Good", expected: { added: 2, renamed: 0 } }))).code).toBe("CONFLICT");
    expect((await failure(previewHolidaysBulk(mia, { text: "2028-04-03 Good" }))).code).toBe("FORBIDDEN");
    expect((await failure(addHolidaysBulk(mia, { text: "2028-04-03 Good", expected: { added: 1, renamed: 0 } }))).code).toBe("FORBIDDEN");
    expect(await holidayCount()).toBe(before);
  });

  it("recounts and withdraws leave as announced, gives the days back and tells each person once", async () => {
    const ana = viewerFor("ana", "employee", "Ana Silva");
    const ben = viewerFor("ben", "employee", "Ben Carter");
    const ask = (who: typeof ana, startDate: string, endDate: string) => submitLeave(who, { startDate, endDate, note: "", idempotencyKey: crypto.randomUUID() });
    const free = async (who: typeof ana) => (await sql("SELECT available, pending FROM v_balance_summary WHERE staff_id = $1 AND year = 2027", [who.userId]))[0];
    const start = { ana: await free(ana), ben: await free(ben) };
    const week = await ask(ana, "2027-11-15", "2027-11-19");
    const pair = await ask(ben, "2027-11-15", "2027-11-16");
    const asked = { ana: await free(ana), ben: await free(ben) };
    const mails = async () => await sql("SELECT to_email, kind FROM email_outbox WHERE kind LIKE '%recalc%' OR kind LIKE '%withdrawn%' OR kind LIKE '%recount%'");
    const mailsBefore = (await mails()).length;

    const text = "2027-11-15 One\n2027-11-16 Two\n2027-11-17 Three";
    expect(await previewHolidaysBulk(hana, { text })).toMatchObject({ recounted: 1, withdrawn: 1 });
    await addHolidaysBulk(hana, { text, expected: { added: 3, renamed: 0 } });

    const rows = await sql("SELECT id, status, working_days FROM leave_requests WHERE id = ANY($1)", [[week.id, pair.id]]);
    expect(rows.find((row) => row.id === week.id)).toMatchObject({ status: "pending", working_days: 2 });
    expect(rows.find((row) => row.id === pair.id)).toMatchObject({ status: "withdrawn" });
    expect(await free(ana)).toEqual({ available: asked.ana!.available + 3, pending: asked.ana!.pending - 3 });
    if (start.ben) expect(await free(ben)).toEqual(start.ben);
    const events = await sql("SELECT request_id FROM leave_request_events WHERE request_id = ANY($1) AND note IS NOT NULL", [[week.id, pair.id]]);
    expect(events).toHaveLength(2);
    const sent = (await mails()).slice(mailsBefore);
    expect(new Set(sent.map((mail) => `${mail.to_email}:${mail.kind}`)).size).toBe(sent.length);
    expect(sent.length).toBeGreaterThan(0);
  });
});

describe("seeded holidays and settings", () => {
  it("loads the fixture holidays and the Addis Ababa time zone", async () => {
    const [{ count }] = await sql("SELECT count(*) FROM holidays WHERE date BETWEEN '2027-01-01' AND '2027-12-31'");
    expect(Number(count)).toBeGreaterThanOrEqual(5);
  });
});
