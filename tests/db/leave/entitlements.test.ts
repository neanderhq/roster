import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { setTestClock } from "../../../lib/clock";
import { lockEntitlement, withTransaction } from "../../../lib/db/tx";
import { getPostgresCode } from "../../../lib/db/pg-error";
import { DomainError } from "../../../lib/errors";
import {
  addAdjustment,
  applyDefaultAllowance,
  setAfterBalanceRead,
  setEntitlement,
} from "../../../features/balances/service";
import { loadBalance, listBalances } from "../../../features/balances/queries";
import { seedUserId, setupAuthDatabase, state, viewerFor } from "../auth/helpers";
import type { IsoDate } from "../../../lib/dates/iso";

setupAuthDatabase("roster_entitlements");

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const TODAY = "2027-03-01" as IsoDate;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sql = async (text: string, values: unknown[] = []) => (await state.database.client.query(text, values)).rows as Record<string, any>[];

beforeEach(() => setTestClock({ now: () => new Date("2027-03-01T09:00:00.000Z") }));
afterAll(() => {
  setTestClock(null);
  setAfterBalanceRead(null);
});

async function failure(promise: Promise<unknown>): Promise<DomainError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    return error as DomainError;
  }
  throw new Error("expected a DomainError");
}

async function sqlError(text: string, values: unknown[] = []): Promise<string> {
  try {
    await state.database.client.query(text, values);
  } catch (error) {
    return getPostgresCode(error);
  }
  return "";
}

const ana = seedUserId("ana");
const ben = seedUserId("ben");
const dana = seedUserId("dana");

describe("seeded balances", () => {
  it("gives Ana 22 available (20 + 2) and Ben 19 (20 - 1) before any requests", async () => {
    expect((await loadBalance(ana, 2027, TODAY))?.available).toBe(22);
    const benBalance = await loadBalance(ben, 2027, TODAY);
    expect(benBalance?.available).toBe(19);
    expect(benBalance?.adjustmentLines).toEqual([expect.objectContaining({ deltaDays: -1, reason: "correction" })]);
  });

  it("seeds 2026 and 2027 entitlements for everyone", async () => {
    const [{ people }] = await sql("SELECT count(*)::int AS people FROM staff");
    for (const year of [2026, 2027]) {
      const [{ n }] = await sql("SELECT count(*)::int AS n FROM leave_entitlements WHERE year = $1", [year]);
      expect(n).toBe(people);
    }
  });

  it("never seeds a negative balance", async () => {
    const [{ n }] = await sql("SELECT count(*)::int AS n FROM v_balance_summary WHERE available < 0");
    expect(n).toBe(0);
  });
});

describe("lockEntitlement", () => {
  it("creates the row once under 10 parallel calls for a new person and year", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => withTransaction((tx) => lockEntitlement(tx, dana, 2035))));
    expect(new Set(results.map((row) => row.available))).toEqual(new Set([20]));
    const [{ n }] = await sql("SELECT count(*)::int AS n FROM leave_entitlements WHERE staff_id = $1 AND year = 2035", [dana]);
    expect(n).toBe(1);
  });
});

describe("adjustments", () => {
  it("lets exactly one of two parallel -3 adjustments through against 4 available", async () => {
    await setEntitlement(hana, { staffId: dana, year: 2040, version: (await lockedVersion(dana, 2040)), annualAllowance: 4, openingBalance: 0 });
    setAfterBalanceRead(() => new Promise((resolve) => setTimeout(resolve, 150)));
    try {
      const outcomes = await Promise.allSettled([
        addAdjustment(hana, { staffId: dana, year: 2040, deltaDays: -3, reason: "first parallel" }),
        addAdjustment(hana, { staffId: dana, year: 2040, deltaDays: -3, reason: "second parallel" }),
      ]);
      const ok = outcomes.filter((outcome) => outcome.status === "fulfilled");
      const rejected = outcomes.filter((outcome): outcome is PromiseRejectedResult => outcome.status === "rejected");
      expect(ok).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0]!.reason as DomainError).code).toBe("NEGATIVE_BALANCE");
    } finally {
      setAfterBalanceRead(null);
    }
    expect((await loadBalance(dana, 2040, TODAY))?.available).toBe(1);
  });

  it("writes an audit row with the available balance before and after", async () => {
    const result = await addAdjustment(hana, { staffId: ana, year: 2027, deltaDays: -2, reason: "Test removal" });
    const [row] = await sql("SELECT before, after FROM audit_log WHERE action = 'balance.adjusted' AND entity_id = $1", [result.id]);
    expect(row.before).toEqual({ available: 22 });
    expect(row.after).toEqual(expect.objectContaining({ available: 20, deltaDays: -2, reason: "Test removal" }));
  });

  it("refuses a zero change, a short reason and a missing person", async () => {
    expect((await failure(addAdjustment(hana, { staffId: ana, year: 2027, deltaDays: 0, reason: "No change" }))).fieldErrors?.deltaDays).toBeDefined();
    expect((await failure(addAdjustment(hana, { staffId: ana, year: 2027, deltaDays: 1, reason: "no" }))).fieldErrors?.reason).toBeDefined();
    expect((await failure(addAdjustment(hana, { staffId: "nobody", year: 2027, deltaDays: 1, reason: "Missing person" }))).code).toBe("NOT_FOUND");
  });

  it("refuses non-HR callers", async () => {
    expect((await failure(addAdjustment(mia, { staffId: ana, year: 2027, deltaDays: 1, reason: "Not allowed" }))).code).toBe("FORBIDDEN");
  });

  it("is append-only for the app and the database", async () => {
    const [row] = await sql("SELECT id FROM balance_adjustments LIMIT 1");
    expect(await sqlError("UPDATE balance_adjustments SET reason = 'changed' WHERE id = $1", [row.id])).toBe("P0001");
    expect(await sqlError("DELETE FROM balance_adjustments WHERE id = $1", [row.id])).toBe("P0001");
  });

  it("rejects bad adjustments at the table", async () => {
    expect(await sqlError("INSERT INTO balance_adjustments (staff_id, year, delta_days, reason, actor_id) VALUES ($1, 2027, 0, 'zero delta', $2)", [ana, seedUserId("hana")])).toBe("23514");
    expect(await sqlError("INSERT INTO balance_adjustments (staff_id, year, delta_days, reason, actor_id) VALUES ($1, 2027, 1, 'xx', $2)", [ana, seedUserId("hana")])).toBe("23514");
  });
});

describe("entitlements", () => {
  it("saves a change with a version bump and an audit row", async () => {
    const version = await lockedVersion(ben, 2036);
    const saved = await setEntitlement(hana, { staffId: ben, year: 2036, version, annualAllowance: 25, openingBalance: 3 });
    expect(saved).toEqual({ version: version + 1, available: 28 });
    const [row] = await sql("SELECT before, after FROM audit_log WHERE action = 'balance.entitlement_changed' AND entity_id = $1", [`${ben}:2036`]);
    expect(row.before).toEqual(expect.objectContaining({ annualAllowance: 20 }));
    expect(row.after).toEqual(expect.objectContaining({ annualAllowance: 25, available: 28 }));
  });

  it("returns STALE with the current values for an old version", async () => {
    const error = await failure(setEntitlement(hana, { staffId: ben, year: 2036, version: 1, annualAllowance: 10, openingBalance: 0 }));
    expect(error.code).toBe("STALE");
    expect((error.details?.current as { annualAllowance: number }).annualAllowance).toBe(25);
  });

  it("refuses a change that would make the balance negative", async () => {
    const [{ version }] = await sql("SELECT version FROM leave_entitlements WHERE staff_id = $1 AND year = 2036", [ben]);
    await addAdjustment(hana, { staffId: ben, year: 2036, deltaDays: -20, reason: "Use most of it up" });
    const error = await failure(setEntitlement(hana, { staffId: ben, year: 2036, version, annualAllowance: 10, openingBalance: 0 }));
    expect(error.code).toBe("NEGATIVE_BALANCE");
    expect(error.message).toBe("Cancel or adjust leave first");
  });

  it("creates the default for everyone without one, once", async () => {
    const [{ people }] = await sql("SELECT count(*)::int AS people FROM staff WHERE status IN ('active', 'invited')");
    expect(await applyDefaultAllowance(hana, { year: 2038 })).toEqual({ created: people });
    expect(await applyDefaultAllowance(hana, { year: 2038 })).toEqual({ created: 0 });
    const [summary] = await sql("SELECT after FROM audit_log WHERE action = 'balance.default_applied' ORDER BY created_at DESC LIMIT 1");
    expect(summary.after).toEqual({ year: 2038, created: 0 });
  });
});

describe("leave request constraints", () => {
  const insert = (id: string, start: string, end: string, status = "pending") =>
    sqlError(
      `INSERT INTO leave_requests (employee_id, leave_year, start_date, end_date, working_days, status, idempotency_key)
       VALUES ($1, EXTRACT(year FROM $2::date), $2::date, $3::date, 3, $4::leave_status, $5)`,
      [id, start, end, status, randomUUID()],
    );

  it("rejects an overlapping pending request (23P01) and accepts it once the first is withdrawn", async () => {
    expect(await insert(ben, "2027-06-07", "2027-06-09")).toBe("");
    expect(await insert(ben, "2027-06-08", "2027-06-10")).toBe("23P01");
    await sql("UPDATE leave_requests SET status = 'withdrawn' WHERE employee_id = $1 AND start_date = '2027-06-07'", [ben]);
    expect(await insert(ben, "2027-06-08", "2027-06-10")).toBe("");
  });

  it("allows overlapping dates for different people", async () => {
    expect(await insert(ana, "2027-06-08", "2027-06-10")).toBe("");
  });

  it("rejects a reversed range and a range across years", async () => {
    expect(await insert(ana, "2027-09-10", "2027-09-08")).toBe("23514");
    expect(
      await sqlError(
        `INSERT INTO leave_requests (employee_id, leave_year, start_date, end_date, working_days, idempotency_key)
         VALUES ($1, 2027, '2027-12-30', '2028-01-04', 3, $2)`,
        [ana, randomUUID()],
      ),
    ).toBe("23514");
    expect(
      await sqlError(
        `INSERT INTO leave_requests (employee_id, leave_year, start_date, end_date, working_days, idempotency_key)
         VALUES ($1, 2026, '2027-10-04', '2027-10-05', 2, $2)`,
        [ana, randomUUID()],
      ),
    ).toBe("23514");
  });

  it("rejects a decision by the requester", async () => {
    expect(
      await sqlError(
        `INSERT INTO leave_requests (employee_id, leave_year, start_date, end_date, working_days, status, decided_by, idempotency_key)
         VALUES ($1, 2027, '2027-10-11', '2027-10-12', 2, 'approved', $1, $2)`,
        [ana, randomUUID()],
      ),
    ).toBe("23514");
  });

  it("refuses a repeated idempotency key for the same person", async () => {
    const key = randomUUID();
    const text = `INSERT INTO leave_requests (employee_id, leave_year, start_date, end_date, working_days, idempotency_key)
                  VALUES ($1, 2027, $2::date, $2::date, 1, $3)`;
    expect(await sqlError(text, [dana, "2027-11-01", key])).toBe("");
    expect(await sqlError(text, [dana, "2027-11-02", key])).toBe("23505");
  });

  it("keeps request events append-only and unique per revision and status", async () => {
    const [request] = await sql("SELECT id FROM leave_requests WHERE employee_id = $1 LIMIT 1", [ana]);
    const event = `INSERT INTO leave_request_events (request_id, revision, to_status, start_date, end_date) VALUES ($1, 1, 'pending', '2027-06-08', '2027-06-10')`;
    expect(await sqlError(event, [request.id])).toBe("");
    expect(await sqlError(event, [request.id])).toBe("23505");
    expect(await sqlError("UPDATE leave_request_events SET revision = 2 WHERE request_id = $1", [request.id])).toBe("P0001");
    expect(await sqlError("DELETE FROM leave_request_events WHERE request_id = $1", [request.id])).toBe("P0001");
  });

  it("counts approved and pending days in the balance view", async () => {
    await withTransaction((tx) => lockEntitlement(tx, dana, 2037));
    await sql(
      `INSERT INTO leave_requests (employee_id, leave_year, start_date, end_date, working_days, status, decided_by, idempotency_key)
       VALUES ($1, 2037, '2037-03-02', '2037-03-04', 3, 'approved', $2, $3), ($1, 2037, '2037-04-06', '2037-04-07', 2, 'pending', NULL, $4)`,
      [dana, seedUserId("mia"), randomUUID(), randomUUID()],
    );
    const [row] = await sql("SELECT used, pending, available FROM v_balance_summary WHERE staff_id = $1 AND year = 2037", [dana]);
    expect(row).toEqual({ used: 3, pending: 2, available: 15 });
    const view = await loadBalance(dana, 2037, "2037-03-10" as IsoDate);
    expect(view).toEqual(expect.objectContaining({ usedTaken: 3, usedUpcoming: 0, pending: 2, available: 15 }));
  });

  it("keeps notes out of the team absences view", async () => {
    const columns = await sql("SELECT column_name FROM information_schema.columns WHERE table_name = 'v_team_absences' ORDER BY ordinal_position");
    expect(columns.map((column) => column.column_name)).toEqual(["employee_id", "start_date", "end_date", "working_days"]);
  });
});

describe("balances list", () => {
  it("lists everyone for HR, and nothing for a manager", async () => {
    const hr = await listBalances(hana, { year: 2027, page: 1 });
    expect(hr.total).toBeGreaterThan(90);
    expect(hr.rows).toHaveLength(25);
    expect(await listBalances(mia, { year: 2027, page: 1 })).toEqual({ rows: [], total: 0 });
  });

  it("shows the company default for a year with no entitlement", async () => {
    const row = (await listBalances(hana, { year: 2050, q: "Ana Silva", page: 1 })).rows[0];
    expect(row).toEqual(expect.objectContaining({ hasEntitlement: false, allowance: 20, available: 20 }));
  });
});

async function lockedVersion(staffId: string, year: number): Promise<number> {
  return (await withTransaction((tx) => lockEntitlement(tx, staffId, year))).version;
}
