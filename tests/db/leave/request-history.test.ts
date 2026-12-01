import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setEmailSender } from "../../../lib/email";
import { FakeSender } from "../../../lib/email/fake-sender";
import type { IsoDate } from "../../../lib/dates/iso";
import { countWorkingDays } from "../../../lib/dates/working-days";
import { seedCompany, seedUserId } from "../../../scripts/seed-synthetic";
import { generateCompany } from "../../fixtures/company";
import { setupAuthDatabase, state } from "../auth/helpers";

const company = generateCompany();
setupAuthDatabase("roster_history", { seed: false });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sql = async (text: string, values: unknown[] = []) => (await state.database.client.query(text, values)).rows as Record<string, any>[];

const COUNT_TABLES = ["user", "staff", "departments", "holidays", "leave_entitlements", "balance_adjustments", "leave_requests", "leave_request_events", "audit_log", "email_outbox"] as const;
const countsFile = "tests/fixtures/acceptance-counts.json";

async function tableCounts(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of COUNT_TABLES) counts[table] = (await sql(`SELECT count(*)::int AS n FROM "${table}"`))[0]!.n;
  return counts;
}

beforeAll(async () => {
  setEmailSender(new FakeSender());
  await seedCompany(state.database.client, company, "acceptance");
}, 300_000);
afterAll(() => setEmailSender(null));

describe("acceptance request history", () => {
  it("loads about 600 requests in the planned mix", async () => {
    const [{ n }] = await sql("SELECT count(*)::int AS n FROM leave_requests");
    expect(n).toBe(600);
    const byStatus = Object.fromEntries((await sql("SELECT status, count(*)::int AS n FROM leave_requests GROUP BY status")).map((row) => [row.status, row.n]));
    expect(byStatus).toEqual({ approved: 360, pending: 72, rejected: 60, withdrawn: 60, cancelled: 48 });
    const [{ edited }] = await sql("SELECT count(*)::int AS edited FROM leave_requests WHERE revision >= 2");
    expect(edited).toBeGreaterThanOrEqual(30);
    const [{ recorded }] = await sql("SELECT count(*)::int AS recorded FROM leave_requests WHERE recorded_by IS NOT NULL");
    expect(recorded).toBe(25);
  });

  it("matches an independent recomputation of every balance, for all 100 people and both years", async () => {
    const entitlements = await sql("SELECT staff_id, year, annual_allowance, opening_balance FROM leave_entitlements");
    expect(entitlements).toHaveLength(200);
    const requests = await sql("SELECT employee_id, leave_year, status, working_days FROM leave_requests");
    const adjustments = await sql("SELECT staff_id, year, delta_days FROM balance_adjustments");
    const summary = new Map((await sql("SELECT * FROM v_balance_summary")).map((row) => [`${row.staff_id}:${row.year}`, row]));
    expect(summary.size).toBe(200);
    for (const entitlement of entitlements) {
      const key = `${entitlement.staff_id}:${entitlement.year}`;
      const mine = requests.filter((r) => r.employee_id === entitlement.staff_id && r.leave_year === entitlement.year);
      const used = mine.filter((r) => r.status === "approved").reduce((sum, r) => sum + r.working_days, 0);
      const pending = mine.filter((r) => r.status === "pending").reduce((sum, r) => sum + r.working_days, 0);
      const adjusted = adjustments.filter((a) => a.staff_id === entitlement.staff_id && a.year === entitlement.year).reduce((sum, a) => sum + a.delta_days, 0);
      const row = summary.get(key)!;
      expect({ used: Number(row.used), pending: Number(row.pending), adjustments: Number(row.adjustments), available: Number(row.available) }).toEqual({
        used,
        pending,
        adjustments: adjusted,
        available: entitlement.annual_allowance + entitlement.opening_balance + adjusted - used - pending,
      });
      expect(Number(row.available)).toBeGreaterThanOrEqual(0);
    }
  });

  it("counts every request's working days the same way the date library does", async () => {
    const holidays = new Set((await sql("SELECT to_char(date, 'YYYY-MM-DD') AS d FROM holidays")).map((row) => row.d as IsoDate));
    const rows = await sql("SELECT to_char(start_date, 'YYYY-MM-DD') AS s, to_char(end_date, 'YYYY-MM-DD') AS e, working_days FROM leave_requests");
    for (const row of rows) expect(row.working_days).toBe(countWorkingDays(row.s as IsoDate, row.e as IsoDate, holidays).days);
  });

  it("matches the five personas exactly (2027)", async () => {
    const expected: Record<string, [number, number, number]> = { ana: [18, 0, 4], ben: [11, 5, 3], chen: [17, 3, 0], dana: [20, 0, 0], eli: [16, 0, 4] };
    for (const [key, [available, pending, used]] of Object.entries(expected)) {
      const [row] = await sql("SELECT available, pending, used FROM v_balance_summary WHERE staff_id = $1 AND year = 2027", [seedUserId(key)]);
      expect({ key, available: Number(row!.available), pending: Number(row!.pending), used: Number(row!.used) }).toEqual({ key, available, pending, used });
    }
  });

  it("gives each persona the history the plan describes", async () => {
    const one = async (key: string, start: string) =>
      (await sql("SELECT r.*, d.email AS decider FROM leave_requests r LEFT JOIN \"user\" d ON d.id = r.decided_by WHERE r.employee_id = $1 AND r.start_date = $2", [seedUserId(key), start]))[0]!;
    expect(await one("ana", "2027-03-01")).toMatchObject({ status: "approved", working_days: 4, decider: "mia@roster.test" });
    expect(await one("ben", "2027-04-12")).toMatchObject({ status: "approved", working_days: 3 });
    expect(await one("ben", "2027-06-07")).toMatchObject({ status: "pending", working_days: 5 });
    expect(await one("chen", "2027-05-13")).toMatchObject({ status: "pending", revision: 2, working_days: 3, decided_by: null });
    expect(await one("dana", "2027-07-05")).toMatchObject({ status: "cancelled" });
    expect(await one("dana", "2027-08-02")).toMatchObject({ status: "withdrawn" });
    expect(await one("eli", "2027-10-04")).toMatchObject({ status: "approved", working_days: 4, decider: "hana@roster.test" });
  });

  it("never has two live requests of one person overlapping", async () => {
    const [{ n }] = await sql(`
      SELECT count(*)::int AS n FROM leave_requests a JOIN leave_requests b
        ON a.employee_id = b.employee_id AND a.id < b.id
       AND a.status IN ('pending','approved') AND b.status IN ('pending','approved')
       AND a.start_date <= b.end_date AND b.start_date <= a.end_date`);
    expect(n).toBe(0);
  });

  it("has real history: an event for every status change, audit rows, and no unsent mail", async () => {
    const [{ missing }] = await sql(`SELECT count(*)::int AS missing FROM leave_requests r WHERE NOT EXISTS (SELECT 1 FROM leave_request_events e WHERE e.request_id = r.id AND e.to_status = r.status)`);
    expect(missing).toBe(0);
    const [{ audits }] = await sql("SELECT count(*)::int AS audits FROM audit_log WHERE action LIKE 'leave.%'");
    expect(audits).toBeGreaterThanOrEqual(600);
    const [{ unsent }] = await sql("SELECT count(*)::int AS unsent FROM email_outbox WHERE status <> 'sent'");
    expect(unsent).toBe(0);
    const [{ payloads }] = await sql("SELECT count(*)::int AS payloads FROM email_outbox WHERE payload IS NOT NULL");
    expect(payloads).toBe(0);
  });

  it("keeps the committed row counts in tests/fixtures/acceptance-counts.json", async () => {
    const counts = await tableCounts();
    if (process.env.UPDATE_ACCEPTANCE_COUNTS === "1") writeFileSync(countsFile, JSON.stringify(counts, null, 2) + "\n");
    expect(counts).toEqual(JSON.parse(readFileSync(countsFile, "utf8")));
  });

  it("is idempotent: seeding again changes no counts", async () => {
    const before = await tableCounts();
    await seedCompany(state.database.client, company, "acceptance");
    expect(await tableCounts()).toEqual(before);
  }, 120_000);
});
