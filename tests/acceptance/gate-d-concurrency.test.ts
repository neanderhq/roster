import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { setTestClock } from "../../lib/clock";
import { setEmailSender } from "../../lib/email";
import { FakeSender } from "../../lib/email/fake-sender";
import { DomainError } from "../../lib/errors";
import { approveLeave, cancelLeave, rejectLeave, withdrawLeave } from "../../features/approvals/service";
import { addAdjustment, setEntitlement } from "../../features/balances/service";
import { addHoliday, updateHoliday } from "../../features/holidays/service";
import { submitLeave } from "../../features/leave/service";
import { updateStaff } from "../../features/staff/service";
import { seedCompany, seedUserId as id } from "../../scripts/seed-synthetic";
import { generateCompany } from "../fixtures/company";
import { setupAuthDatabase, state, viewerFor } from "../db/auth/helpers";

// Gate D runs against its own database with the acceptance company, through the services,
// with one pooled connection per racing call and the test pause after each balance read.
setupAuthDatabase("roster_gate_d", { seed: false });

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const hugo = viewerFor("hugo", "hr_admin", "Hugo Lindgren");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const ana = viewerFor("ana", "employee", "Ana Silva");
const ben = viewerFor("ben", "employee", "Ben Carter");
const dana = viewerFor("dana", "employee", "Dana Haile");
const omar = viewerFor("omar", "employee", "Omar Farouk");

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sql = async (text: string, values: unknown[] = []) => (await state.database.client.query(text, values)).rows as Record<string, any>[];
const available = async (key: string) => Number((await sql("SELECT available FROM v_balance_summary WHERE staff_id = $1 AND year = 2027", [id(key)]))[0]!.available);
/** Moves the 2027 allowance so the person has exactly `days` available. */
async function leaveExactly(key: string, days: number) {
  await sql("UPDATE leave_entitlements SET annual_allowance = annual_allowance + $2 WHERE staff_id = $1 AND year = 2027", [id(key), days - (await available(key))]);
  expect(await available(key)).toBe(days);
}
const submit = (viewer: typeof ana, startDate: string, endDate: string) => submitLeave(viewer, { startDate, endDate, idempotencyKey: randomUUID() });
const row = async (requestId: string) => (await sql("SELECT status, version, revision, working_days FROM leave_requests WHERE id = $1", [requestId]))[0]!;
const events = async (requestId: string) => (await sql("SELECT count(*)::int AS n FROM leave_request_events WHERE request_id = $1", [requestId]))[0]!.n as number;
const outbox = async (requestId: string, kind: string) => (await sql("SELECT count(*)::int AS n FROM email_outbox WHERE kind = $2 AND idempotency_key LIKE $1", [`request:${requestId}:%`, kind]))[0]!.n as number;
async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    if (error instanceof DomainError) return error.code;
    throw error;
  }
}
const paused = async <T>(fn: () => Promise<T>): Promise<T> => {
  process.env.TEST_PAUSE_AFTER_BALANCE_READ = "200";
  try {
    return await fn();
  } finally {
    delete process.env.TEST_PAUSE_AFTER_BALANCE_READ;
  }
};

beforeAll(async () => {
  setEmailSender(new FakeSender());
  await seedCompany(state.database.client, generateCompany(), "acceptance");
  setTestClock({ now: () => new Date("2027-02-01T09:00:00.000Z") });
}, 300_000);
afterEach(() => delete process.env.TEST_PAUSE_AFTER_BALANCE_READ);
afterAll(() => {
  setTestClock(null);
  setEmailSender(null);
});

describe("D: concurrency", () => {
  it("10 parallel 3-day submits against 5 available: exactly 1 succeeds", async () => {
    await leaveExactly("omar", 5);
    const mondays = ["2027-06-07", "2027-06-14", "2027-06-21", "2027-06-28", "2027-07-05", "2027-07-12", "2027-07-19", "2027-07-26", "2027-08-09", "2027-08-16"];
    const wednesday = (monday: string) => `${monday.slice(0, 8)}${String(Number(monday.slice(8)) + 2).padStart(2, "0")}`;
    const codes = await paused(() => Promise.all(mondays.map((monday) => codeOf(submit(omar, monday, wednesday(monday))))));
    expect(codes.filter((code) => code === "OK")).toHaveLength(1);
    expect(codes.filter((code) => code === "INSUFFICIENT_BALANCE")).toHaveLength(9);
    expect(await available("omar")).toBe(2);
  });

  it("approve and withdraw at the same moment: exactly one wins", async () => {
    const request = await submit(ben, "2027-11-15", "2027-11-16");
    const input = { requestId: request.id, version: (await row(request.id)).version };
    const codes = await paused(() => Promise.all([codeOf(approveLeave(mia, input)), codeOf(withdrawLeave(ben, input))]));
    expect(codes.filter((code) => code === "OK")).toHaveLength(1);
    expect(["approved", "withdrawn"]).toContain((await row(request.id)).status);
    expect(await events(request.id)).toBe(2);
    expect(await available("ben")).toBeGreaterThanOrEqual(0);
  });

  it("a -3 adjustment against a submit for the last 3 days: exactly one wins, never negative", async () => {
    await leaveExactly("dana", 3);
    const codes = await paused(() =>
      Promise.all([codeOf(addAdjustment(hana, { staffId: id("dana"), year: 2027, deltaDays: -3, reason: "Race test" })), codeOf(submit(dana, "2027-12-06", "2027-12-08"))]),
    );
    expect(codes.filter((code) => code === "OK")).toHaveLength(1);
    expect(await available("dana")).toBe(0);
  });
});

describe("D: replays", () => {
  it("re-sent approve, reject, withdraw and cancel give one transition, one event, one outbox row and one balance effect each", async () => {
    await leaveExactly("ana", 15);
    const approved = await submit(ana, "2027-10-04", "2027-10-05");
    const rejected = await submit(ana, "2027-10-11", "2027-10-12");
    const withdrawn = await submit(ana, "2027-10-18", "2027-10-19");
    const at = async (requestId: string) => ({ requestId, version: (await row(requestId)).version });

    const approve = await at(approved.id);
    const approvals = await Promise.all([approveLeave(mia, approve), approveLeave(mia, approve)].map(codeOf));
    expect(approvals.filter((code) => code === "OK").length).toBeGreaterThanOrEqual(1);
    await approveLeave(mia, approve);
    expect(await events(approved.id)).toBe(2);
    expect(await outbox(approved.id, "request_approved")).toBe(1);

    const reject = { ...(await at(rejected.id)), note: "Team offsite" };
    await rejectLeave(mia, reject);
    await rejectLeave(mia, reject);
    expect(await events(rejected.id)).toBe(2);
    expect(await outbox(rejected.id, "request_rejected")).toBe(1);

    const withdraw = await at(withdrawn.id);
    await withdrawLeave(ana, withdraw);
    await withdrawLeave(ana, withdraw);
    expect(await events(withdrawn.id)).toBe(2);
    expect(await available("ana")).toBe(13);

    const cancel = { ...(await at(approved.id)), reason: null };
    await cancelLeave(ana, cancel);
    await cancelLeave(ana, cancel);
    expect((await row(approved.id)).status).toBe("cancelled");
    expect(await events(approved.id)).toBe(3);
    expect(await available("ana")).toBe(15);
  });

  it("a double-submitted form makes one request", async () => {
    const key = randomUUID();
    const input = { startDate: "2027-11-22", endDate: "2027-11-23", idempotencyKey: key };
    const results = await paused(() => Promise.all([submitLeave(ana, input), submitLeave(ana, input)]));
    expect(new Set(results.map((result) => result.id)).size).toBe(1);
    expect(results.filter((result) => result.replay)).toHaveLength(1);
    expect(await events(results[0]!.id)).toBe(1);
    expect(await outbox(results[0]!.id, "request_submitted")).toBe(1);
  });
});

describe("D: conflicts", () => {
  it("two HR users save the same staff record: the second gets STALE with the newer values", async () => {
    const [person] = await sql(
      `SELECT s.user_id AS "userId", s.version, u.name, u.email, s.job_title AS "jobTitle", s.department_id AS "departmentId", s.manager_id AS "managerId", u.role
       FROM staff s JOIN "user" u ON u.id = s.user_id WHERE s.user_id = $1`,
      [id("ben")],
    );
    await updateStaff(hana, { ...person, jobTitle: "First save" });
    const error = (await updateStaff(hugo, { ...person, jobTitle: "Second save" }).catch((caught: unknown) => caught)) as DomainError;
    expect(error.code).toBe("STALE");
    expect(error.details?.current).toMatchObject({ jobTitle: "First save" });
  });

  it("two HR users save the same entitlement and the same holiday: the second gets STALE", async () => {
    const [entitlement] = await sql("SELECT version FROM leave_entitlements WHERE staff_id = $1 AND year = 2027", [id("chen")]);
    const input = { staffId: id("chen"), year: 2027, version: entitlement!.version, annualAllowance: 21, openingBalance: 0 };
    await setEntitlement(hana, input);
    expect(await codeOf(setEntitlement(hugo, { ...input, annualAllowance: 22 }))).toBe("STALE");

    const [holiday] = await sql("SELECT id, version, date::text AS date FROM holidays WHERE date = '2027-01-07'");
    await updateHoliday(hana, { id: holiday!.id, version: holiday!.version, date: holiday!.date, name: "Renamed once" });
    const stale = (await updateHoliday(hugo, { id: holiday!.id, version: holiday!.version, date: holiday!.date, name: "Renamed twice" }).catch((caught: unknown) => caught)) as DomainError;
    expect(stale.code).toBe("STALE");
    expect(stale.details?.current).toMatchObject({ name: "Renamed once" });
  });
});

describe("D: holidays", () => {
  it("a new holiday recalculates a pending and a future approved request, with events and audit, and leaves started leave alone", async () => {
    const [pending] = await sql("SELECT id, working_days FROM leave_requests WHERE employee_id = $1 AND status = 'pending' AND start_date = '2027-06-07'", [id("ben")]);
    const [approved] = await sql("SELECT id, working_days FROM leave_requests WHERE employee_id = $1 AND status = 'approved' AND start_date = '2027-03-01'", [id("ana")]);
    const [started] = await sql(
      "SELECT id, working_days, start_date::text AS start_date FROM leave_requests WHERE status = 'approved' AND start_date < '2027-02-01' AND end_date > start_date AND leave_year = 2027 ORDER BY start_date LIMIT 1",
    );
    const eventsBefore = { pending: await events(pending!.id), approved: await events(approved!.id), started: started ? await events(started.id) : 0 };

    await addHoliday(hana, { date: "2027-06-09", name: "Midsummer test" });
    await addHoliday(hana, { date: "2027-03-03", name: "Spring test" });
    if (started) {
      const next = new Date(`${started.start_date}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      await addHoliday(hana, { date: next.toISOString().slice(0, 10), name: "Past test" }).catch(() => undefined);
    }

    expect((await row(pending!.id)).working_days).toBe(pending!.working_days - 1);
    expect((await row(approved!.id)).working_days).toBe(approved!.working_days - 1);
    expect(await events(pending!.id)).toBe(eventsBefore.pending + 1);
    expect(await events(approved!.id)).toBe(eventsBefore.approved + 1);
    const audits = await sql("SELECT count(*)::int AS n FROM audit_log WHERE action = 'leave.recalculated' AND entity_id IN ($1, $2)", [pending!.id, approved!.id]);
    expect(audits[0]!.n).toBe(2);
    if (started) {
      expect((await row(started.id)).working_days).toBe(started.working_days);
      expect(await events(started.id)).toBe(eventsBefore.started);
    }
  });
});
