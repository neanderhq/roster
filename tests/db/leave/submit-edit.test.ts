import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setTestClock } from "../../../lib/clock";
import { setEmailSender } from "../../../lib/email";
import { FakeSender } from "../../../lib/email/fake-sender";
import { DomainError, type ErrorCode } from "../../../lib/errors";
import { addAdjustment } from "../../../features/balances/service";
import { editLeave, previewLeave, recordLeaveForEmployee, submitLeave } from "../../../features/leave/service";
import { seedUserId, setupAuthDatabase, state, viewerFor } from "../auth/helpers";

setupAuthDatabase("roster_leave_submit");

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const ana = viewerFor("ana", "employee", "Ana Silva");
const ben = viewerFor("ben", "employee", "Ben Carter");
const chen = viewerFor("chen", "manager", "Chen Wei");
const hugo = viewerFor("hugo", "hr_admin", "Hugo Lindgren");
const dana = viewerFor("dana", "employee", "Dana Haile");
const omar = viewerFor("omar", "employee", "Omar Farouk");
const eli = viewerFor("eli", "employee", "Eli Cohen");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sql = async (text: string, values: unknown[] = []) => (await state.database.client.query(text, values)).rows as Record<string, any>[];

beforeAll(() => setEmailSender(new FakeSender()));
beforeEach(() => setTestClock({ now: () => new Date("2027-02-01T09:00:00.000Z") }));
afterAll(() => {
  setEmailSender(null);
  setTestClock(null);
  delete process.env.TEST_PAUSE_AFTER_BALANCE_READ;
});

const submit = (viewer: typeof ana, startDate: string, endDate: string, extra: Record<string, unknown> = {}) =>
  submitLeave(viewer, { startDate, endDate, idempotencyKey: randomUUID(), ...extra });

async function codeOf(promise: Promise<unknown>): Promise<ErrorCode> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    return (error as DomainError).code;
  }
  throw new Error("expected a DomainError");
}

async function counts() {
  const [row] = await sql(`SELECT (SELECT count(*) FROM leave_requests)::int AS requests,
                                  (SELECT count(*) FROM leave_request_events)::int AS events,
                                  (SELECT count(*) FROM audit_log WHERE action LIKE 'leave.%')::int AS audits`);
  return row;
}

const balance = async (key: string, year = 2027) =>
  (await sql("SELECT used, pending, available FROM v_balance_summary WHERE staff_id = $1 AND year = $2", [seedUserId(key), year]))[0]!;

describe("submitLeave validations (clock 2027-02-01)", () => {
  const cases: Array<[string, string, string, ErrorCode]> = [
    ["a weekend", "2027-05-01", "2027-05-02", "NO_WORKING_DAYS"],
    ["a company holiday", "2027-04-30", "2027-04-30", "NO_WORKING_DAYS"],
    ["an end before the start", "2027-06-10", "2027-06-09", "INVALID_DATES"],
    ["a date that does not exist", "2027-02-30", "2027-03-01", "INVALID_DATES"],
    ["a start in the past", "2027-01-20", "2027-01-21", "PAST_DATE"],
    ["two leave years", "2027-12-30", "2028-01-04", "CROSSES_YEAR"],
    ["more days than are available", "2027-06-14", "2027-07-12", "INSUFFICIENT_BALANCE"],
  ];
  for (const [label, start, end, code] of cases) {
    it(`refuses ${label} with ${code} and writes nothing`, async () => {
      const before = await counts();
      expect(await codeOf(submit(dana, start, end))).toBe(code);
      expect(await counts()).toEqual(before);
    });
  }

  it("refuses an overlap with OVERLAP", async () => {
    await submit(ben, "2027-08-02", "2027-08-04");
    const before = await counts();
    expect(await codeOf(submit(ben, "2027-08-04", "2027-08-06"))).toBe("OVERLAP");
    expect(await counts()).toEqual(before);
  });

  it("starts today", async () => {
    const result = await submit(omar, "2027-02-01", "2027-02-01");
    expect(result).toMatchObject({ status: "pending", workingDays: 1, revision: 1, replay: false });
  });

  it("writes the request, its first event and an audit row without the note", async () => {
    const result = await submit(ana, "2027-09-06", "2027-09-08", { note: "SECRET-NOTE-123" });
    expect(result.workingDays).toBe(3);
    const [event] = await sql("SELECT from_status, to_status, revision, note FROM leave_request_events WHERE request_id = $1", [result.id]);
    expect(event).toEqual({ from_status: null, to_status: "pending", revision: 1, note: null });
    const audits = await sql("SELECT action, before, after FROM audit_log WHERE entity_id = $1", [result.id]);
    expect(audits).toHaveLength(1);
    expect(audits[0]!.action).toBe("leave.submitted");
    expect(JSON.stringify(audits[0])).not.toContain("SECRET-NOTE-123");
  });
});

describe("approver resolution", () => {
  it("refuses with NO_APPROVER when the only other HR admin is gone", async () => {
    await sql("UPDATE staff SET status = 'deactivated' WHERE user_id = $1", [seedUserId("hugo")]);
    try {
      const before = await counts();
      expect(await codeOf(submit(hana, "2027-10-04", "2027-10-05"))).toBe("NO_APPROVER");
      expect(await counts()).toEqual(before);
    } finally {
      await sql("UPDATE staff SET status = 'active' WHERE user_id = $1", [seedUserId("hugo")]);
    }
  });

  it("falls back to HR when the manager is deactivated (Eli under Max)", async () => {
    expect((await submit(eli, "2027-10-04", "2027-10-07")).status).toBe("pending");
  });
});

describe("idempotency", () => {
  it("returns the same request, flagged as a replay, for a repeated key", async () => {
    const key = randomUUID();
    const first = await submitLeave(hugo, { startDate: "2027-11-01", endDate: "2027-11-02", idempotencyKey: key });
    const second = await submitLeave(hugo, { startDate: "2027-11-01", endDate: "2027-11-02", idempotencyKey: key });
    expect(first.replay).toBe(false);
    expect(second).toMatchObject({ id: first.id, replay: true });
    const [{ n }] = await sql("SELECT count(*)::int AS n FROM leave_requests WHERE idempotency_key = $1", [key]);
    expect(n).toBe(1);
  });

  it("makes one row of two parallel submits with the same key", async () => {
    process.env.TEST_PAUSE_AFTER_BALANCE_READ = "100";
    const key = randomUUID();
    const results = await Promise.all([1, 2].map(() => submitLeave(dana, { startDate: "2027-11-08", endDate: "2027-11-09", idempotencyKey: key })));
    delete process.env.TEST_PAUSE_AFTER_BALANCE_READ;
    expect(results.filter((r) => r.replay)).toHaveLength(1);
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
  });
});

describe("races", () => {
  it("lets exactly one of 10 parallel 3-day requests through against 5 available", async () => {
    // Omar already has 1 pending day from an earlier test: an allowance of 6 leaves exactly 5.
    await sql("UPDATE leave_entitlements SET annual_allowance = 6, opening_balance = 0 WHERE staff_id = $1 AND year = 2027", [seedUserId("omar")]);
    expect((await balance("omar")).available).toBe(5);
    process.env.TEST_PAUSE_AFTER_BALANCE_READ = "200";
    const mondays = ["2027-06-07", "2027-06-14", "2027-06-21", "2027-06-28", "2027-07-05", "2027-07-12", "2027-07-19", "2027-07-26", "2027-08-09", "2027-08-16"];
    const outcomes = await Promise.allSettled(mondays.map((monday) => submit(omar, monday, monday.replace(/-\d\d$/, (d) => `-${String(Number(d.slice(1)) + 2).padStart(2, "0")}`))));
    delete process.env.TEST_PAUSE_AFTER_BALANCE_READ;
    const succeeded = outcomes.filter((o) => o.status === "fulfilled");
    expect(succeeded).toHaveLength(1);
    for (const o of outcomes) {
      if (o.status === "rejected") expect((o.reason as DomainError).code).toBe("INSUFFICIENT_BALANCE");
    }
    expect((await balance("omar")).available).toBe(2);
  });

  it("lets exactly one of a -3 adjustment and a 3-day submit take the last 3 days", async () => {
    // Leave Ben exactly 3 days: raise or lower the allowance by whatever his current balance needs.
    const [{ available }] = await sql("SELECT available FROM v_balance_summary WHERE staff_id = $1 AND year = 2027", [seedUserId("ben")]);
    await sql("UPDATE leave_entitlements SET annual_allowance = annual_allowance + $2 WHERE staff_id = $1 AND year = 2027", [seedUserId("ben"), 3 - Number(available)]);
    expect((await balance("ben")).available).toBe(3);
    process.env.TEST_PAUSE_AFTER_BALANCE_READ = "200";
    const outcomes = await Promise.allSettled([
      addAdjustment(hana, { staffId: seedUserId("ben"), year: 2027, deltaDays: -3, reason: "Race test" }),
      submit(ben, "2027-12-06", "2027-12-08"),
    ]);
    delete process.env.TEST_PAUSE_AFTER_BALANCE_READ;
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    expect((await balance("ben")).available).toBe(0);
  });
});

describe("editLeave", () => {
  it("sends an approved future request back to pending at revision 2 (Chen 17 / 3 / 0)", async () => {
    const recorded = await recordLeaveForEmployee(hana, { employeeId: chen.userId, startDate: "2027-05-14", endDate: "2027-05-17" });
    expect(recorded).toMatchObject({ status: "approved", workingDays: 2 });
    expect(await balance("chen")).toMatchObject({ used: 2 });
    const edited = await editLeave(chen, { requestId: recorded.id, version: recorded.version, startDate: "2027-05-13", endDate: "2027-05-17" });
    expect(edited).toMatchObject({ status: "pending", revision: 2, workingDays: 3, version: recorded.version + 1 });
    const figures = await balance("chen");
    expect(figures).toMatchObject({ available: 17, pending: 3, used: 0 });
    const [row] = await sql("SELECT decided_by, decided_at FROM leave_requests WHERE id = $1", [recorded.id]);
    expect(row).toEqual({ decided_by: null, decided_at: null });
    const events = await sql("SELECT revision, from_status, to_status FROM leave_request_events WHERE request_id = $1 ORDER BY revision", [recorded.id]);
    expect(events).toEqual([
      { revision: 1, from_status: null, to_status: "approved" },
      { revision: 2, from_status: "approved", to_status: "pending" },
    ]);
  });

  it("refuses a stale version with STALE and someone else's request with NOT_FOUND", async () => {
    const own = await submit(dana, "2027-12-13", "2027-12-14");
    expect(await codeOf(editLeave(dana, { requestId: own.id, version: own.version + 5, startDate: "2027-12-13", endDate: "2027-12-15" }))).toBe("STALE");
    expect(await codeOf(editLeave(ana, { requestId: own.id, version: own.version, startDate: "2027-12-13", endDate: "2027-12-15" }))).toBe("NOT_FOUND");
  });

  it("lets a pending request grow, counting the days it already holds only once", async () => {
    const own = await submit(ana, "2027-12-20", "2027-12-21");
    const grown = await editLeave(ana, { requestId: own.id, version: own.version, startDate: "2027-12-20", endDate: "2027-12-22" });
    expect(grown).toMatchObject({ workingDays: 3, revision: 2, status: "pending" });
  });

  it("refuses to edit approved leave that has started with PAST_DATE", async () => {
    const past = await recordLeaveForEmployee(hana, { employeeId: ana.userId, startDate: "2027-01-11", endDate: "2027-01-12" });
    expect(await codeOf(editLeave(ana, { requestId: past.id, version: past.version, startDate: "2027-03-08", endDate: "2027-03-09" }))).toBe("PAST_DATE");
  });
});

describe("recordLeaveForEmployee", () => {
  it("records approved past leave for Ana, with HR as decider and recorder", async () => {
    const [row] = await sql("SELECT recorded_by, decided_by, status FROM leave_requests WHERE employee_id = $1 AND start_date = '2027-01-11'", [ana.userId]);
    expect(row).toEqual({ recorded_by: hana.userId, decided_by: hana.userId, status: "approved" });
    const audit = await sql("SELECT action FROM audit_log WHERE action = 'leave.recorded'");
    expect(audit.length).toBeGreaterThan(0);
  });

  it("refuses HR recording for themself and anyone else recording", async () => {
    expect(await codeOf(recordLeaveForEmployee(hana, { employeeId: hana.userId, startDate: "2027-03-01", endDate: "2027-03-01" }))).toBe("FORBIDDEN");
    expect(await codeOf(recordLeaveForEmployee(chen, { employeeId: ana.userId, startDate: "2027-03-01", endDate: "2027-03-01" }))).toBe("FORBIDDEN");
  });

  it("still applies every other check, such as holidays and balance", async () => {
    expect(await codeOf(recordLeaveForEmployee(hana, { employeeId: ana.userId, startDate: "2027-04-30", endDate: "2027-04-30" }))).toBe("NO_WORKING_DAYS");
    expect(await codeOf(recordLeaveForEmployee(hana, { employeeId: ana.userId, startDate: "2027-06-01", endDate: "2027-08-31" }))).toBe("INSUFFICIENT_BALANCE");
  });
});

describe("previewLeave", () => {
  it("reports days, exclusions and the balance after, without writing anything", async () => {
    const before = await counts();
    const result = await previewLeave(dana, { startDate: "2027-04-28", endDate: "2027-05-06" });
    expect(result).toMatchObject({ ok: true, days: 5, excludedWeekends: 2, excludedHolidays: ["2027-04-30", "2027-05-05"] });
    if (result.ok) expect(result.availableAfter).toBe(result.availableBefore - 5);
    expect(await counts()).toEqual(before);
  });

  it("returns the first validation error instead of throwing", async () => {
    expect(await previewLeave(dana, { startDate: "2027-01-20", endDate: "2027-01-21" })).toMatchObject({ ok: false, code: "PAST_DATE" });
    expect(await previewLeave(dana, { startDate: "2027-05-01", endDate: "2027-05-02" })).toMatchObject({ ok: false, code: "NO_WORKING_DAYS" });
  });
});
