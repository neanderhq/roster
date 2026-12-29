import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setTestClock } from "../../../lib/clock";
import { setEmailSender } from "../../../lib/email";
import { FakeSender } from "../../../lib/email/fake-sender";
import { DomainError, type ErrorCode } from "../../../lib/errors";
import { approvalQueue } from "../../../features/approvals/queries";
import { approveLeave, cancelLeave, rejectLeave, withdrawLeave } from "../../../features/approvals/service";
import { addHoliday, deleteHoliday } from "../../../features/holidays/service";
import { editLeave, recordLeaveForEmployee, submitLeave } from "../../../features/leave/service";
import { seedUserId, setupAuthDatabase, state, viewerFor } from "../auth/helpers";

setupAuthDatabase("roster_leave_decisions");

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const oscar = viewerFor("oscar", "manager", "Oscar Larsen");
const ana = viewerFor("ana", "employee", "Ana Silva");
const ben = viewerFor("ben", "employee", "Ben Carter");
const dana = viewerFor("dana", "employee", "Dana Haile");
const eli = viewerFor("eli", "employee", "Eli Cohen");
const omar = viewerFor("omar", "employee", "Omar Farouk");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sql = async (text: string, values: unknown[] = []) => (await state.database.client.query(text, values)).rows as Record<string, any>[];

beforeAll(() => setEmailSender(new FakeSender()));
beforeEach(() => setTestClock({ now: () => new Date("2027-02-01T09:00:00.000Z") }));
afterAll(() => {
  setEmailSender(null);
  setTestClock(null);
  delete process.env.TEST_PAUSE_AFTER_BALANCE_READ;
});

const submit = (viewer: typeof ana, startDate: string, endDate: string) => submitLeave(viewer, { startDate, endDate, idempotencyKey: randomUUID() });
const balance = async (key: string) =>
  (await sql("SELECT available, pending, used FROM v_balance_summary WHERE staff_id = $1 AND year = 2027", [seedUserId(key)]))[0]!;
const events = (id: string) => sql("SELECT revision, from_status, to_status, actor_id, note FROM leave_request_events WHERE request_id = $1 ORDER BY created_at, to_status", [id]);

async function codeOf(promise: Promise<unknown>): Promise<ErrorCode> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    return (error as DomainError).code;
  }
  throw new Error("expected a DomainError");
}

describe("approving", () => {
  it("lets Ana's manager approve once; approving again is a replay with one event", async () => {
    const request = await submit(ana, "2027-03-01", "2027-03-05");
    expect(request.workingDays).toBe(4); // 2 March is a holiday
    const approved = await approveLeave(mia, { requestId: request.id, version: request.version });
    expect(approved).toMatchObject({ status: "approved", replay: false });
    const again = await approveLeave(mia, { requestId: request.id, version: request.version });
    expect(again).toMatchObject({ status: "approved", replay: true });
    const [row] = await sql("SELECT decided_by, decided_at FROM leave_requests WHERE id = $1", [request.id]);
    expect(row!.decided_by).toBe(mia.userId);
    expect(row!.decided_at).not.toBeNull();
    expect(await events(request.id)).toHaveLength(2);
    expect((await sql("SELECT 1 FROM audit_log WHERE entity_id = $1 AND action = 'leave.approved'", [request.id]))).toHaveLength(1);
    expect(await balance("ana")).toMatchObject({ available: 18, pending: 0, used: 4 });
  });

  it("answers CONFLICT when someone else already decided", async () => {
    const request = await submit(ben, "2027-04-12", "2027-04-14");
    await approveLeave(mia, { requestId: request.id, version: request.version });
    expect(await codeOf(approveLeave(hana, { requestId: request.id, version: request.version }))).toBe("CONFLICT");
    expect(await codeOf(rejectLeave(hana, { requestId: request.id, version: request.version, note: "Too late" }))).toBe("CONFLICT");
  });

  it("answers STALE for an old version of a request that is still pending", async () => {
    const request = await submit(omar, "2027-03-15", "2027-03-15");
    expect(await codeOf(approveLeave(oscar, { requestId: request.id, version: request.version + 3 }))).toBe("STALE");
  });

  it("hides another team's request and your own as NOT_FOUND", async () => {
    const omars = await submit(omar, "2027-03-22", "2027-03-22");
    expect(await codeOf(approveLeave(mia, { requestId: omars.id, version: omars.version }))).toBe("NOT_FOUND");
    const miasOwn = await submit(mia, "2027-03-22", "2027-03-23");
    expect(await codeOf(approveLeave(mia, { requestId: miasOwn.id, version: miasOwn.version }))).toBe("NOT_FOUND");
    expect(await codeOf(approveLeave(ana, { requestId: omars.id, version: omars.version }))).toBe("NOT_FOUND");
    // The database refuses it as well, if a bug ever got that far.
    const [{ n }] = await sql("SELECT count(*)::int AS n FROM leave_requests WHERE id = $1 AND status = 'pending'", [miasOwn.id]);
    expect(n).toBe(1);
    await expect(sql("UPDATE leave_requests SET decided_by = employee_id WHERE id = $1", [miasOwn.id])).rejects.toThrow();
  });

  it("lets HR approve as the fallback when the manager is deactivated (Eli 16 / 0 / 4)", async () => {
    const request = await submit(eli, "2027-10-04", "2027-10-07");
    expect(await codeOf(approveLeave(mia, { requestId: request.id, version: request.version }))).toBe("NOT_FOUND");
    expect(await approveLeave(hana, { requestId: request.id, version: request.version })).toMatchObject({ status: "approved" });
    expect(await balance("eli")).toMatchObject({ available: 16, pending: 0, used: 4 });
  });
});

describe("rejecting", () => {
  it("needs a note and stores it on the request and its history", async () => {
    const request = await submit(dana, "2027-08-02", "2027-08-03");
    expect(await codeOf(rejectLeave(mia, { requestId: request.id, version: request.version, note: "  " }))).toBe("INVALID");
    expect(await codeOf(rejectLeave(mia, { requestId: request.id, version: request.version, note: "x".repeat(501) }))).toBe("INVALID");
    const rejected = await rejectLeave(mia, { requestId: request.id, version: request.version, note: "Release week" });
    expect(rejected.status).toBe("rejected");
    const [row] = await sql("SELECT decision_note, decided_by FROM leave_requests WHERE id = $1", [request.id]);
    expect(row).toEqual({ decision_note: "Release week", decided_by: mia.userId });
    expect((await events(request.id)).at(-1)).toMatchObject({ to_status: "rejected", note: "Release week" });
    expect(await balance("dana")).toMatchObject({ available: 20, pending: 0 });
  });
});

describe("withdrawing and cancelling", () => {
  it("lets only the requester withdraw their own pending request", async () => {
    const request = await submit(dana, "2027-08-09", "2027-08-10");
    expect(await codeOf(withdrawLeave(mia, { requestId: request.id, version: request.version }))).toBe("NOT_FOUND");
    expect(await withdrawLeave(dana, { requestId: request.id, version: request.version })).toMatchObject({ status: "withdrawn", replay: false });
    expect(await withdrawLeave(dana, { requestId: request.id, version: request.version })).toMatchObject({ status: "withdrawn", replay: true });
    expect(await events(request.id)).toHaveLength(2);
  });

  it("withdraws over an older version when the dates are the ones the person saw", async () => {
    const request = await submit(dana, "2027-08-16", "2027-08-17");
    const edited = await editLeave(dana, { requestId: request.id, version: request.version, startDate: "2027-08-16", endDate: "2027-08-17", note: "New note" });
    expect(edited.version).toBeGreaterThan(request.version);
    expect(await codeOf(withdrawLeave(dana, { requestId: request.id, version: request.version }))).toBe("STALE");
    const moved = { requestId: request.id, version: request.version, dates: { start: "2027-08-16", end: "2027-08-18" } };
    expect(await codeOf(withdrawLeave(dana, moved))).toBe("STALE");
    expect(await withdrawLeave(dana, { ...moved, dates: { start: "2027-08-16", end: "2027-08-17" } })).toMatchObject({ status: "withdrawn", replay: false });
  });

  it("gives the days back when Dana cancels approved leave before it starts (20 available)", async () => {
    const request = await submit(dana, "2027-07-05", "2027-07-09");
    await approveLeave(mia, { requestId: request.id, version: request.version });
    expect(await balance("dana")).toMatchObject({ used: 5 });
    const approved = (await sql("SELECT version FROM leave_requests WHERE id = $1", [request.id]))[0]!;
    expect(await cancelLeave(dana, { requestId: request.id, version: approved.version })).toMatchObject({ status: "cancelled" });
    expect(await balance("dana")).toMatchObject({ available: 20, used: 0 });
  });

  it("refuses the requester after the start date, and lets HR cancel with a reason", async () => {
    const past = await recordLeaveForEmployee(hana, { employeeId: dana.userId, startDate: "2027-01-11", endDate: "2027-01-12" });
    expect(await codeOf(cancelLeave(dana, { requestId: past.id, version: past.version }))).toBe("NOT_FOUND");
    expect(await codeOf(cancelLeave(hana, { requestId: past.id, version: past.version }))).toBe("INVALID");
    const cancelled = await cancelLeave(hana, { requestId: past.id, version: past.version, reason: "Entered by mistake" });
    expect(cancelled.status).toBe("cancelled");
    expect((await events(past.id)).at(-1)).toMatchObject({ to_status: "cancelled", note: "Entered by mistake" });
    expect(await balance("dana")).toMatchObject({ available: 20 });
  });

  it("refuses to cancel leave that is not approved", async () => {
    const request = await submit(omar, "2027-11-15", "2027-11-15");
    expect(await codeOf(cancelLeave(hana, { requestId: request.id, version: request.version, reason: "Not approved yet" }))).toBe("CONFLICT");
  });
});

describe("races", () => {
  it("lets exactly one of approve and withdraw win; the other gets CONFLICT", async () => {
    const request = await submit(ana, "2027-11-01", "2027-11-02");
    process.env.TEST_PAUSE_AFTER_BALANCE_READ = "200";
    const outcomes = await Promise.allSettled([
      approveLeave(mia, { requestId: request.id, version: request.version }),
      withdrawLeave(ana, { requestId: request.id, version: request.version }),
    ]);
    delete process.env.TEST_PAUSE_AFTER_BALANCE_READ;
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    const loser = outcomes.find((o) => o.status === "rejected") as PromiseRejectedResult;
    expect((loser.reason as DomainError).code).toBe("CONFLICT");
    const [row] = await sql("SELECT status FROM leave_requests WHERE id = $1", [request.id]);
    expect(await events(request.id)).toHaveLength(2);
    expect(["approved", "withdrawn"]).toContain(row!.status);
  });

  it("writes one event when the same approval arrives twice at once", async () => {
    const request = await submit(ben, "2027-11-08", "2027-11-09");
    process.env.TEST_PAUSE_AFTER_BALANCE_READ = "150";
    const results = await Promise.all([1, 2].map(() => approveLeave(mia, { requestId: request.id, version: request.version })));
    delete process.env.TEST_PAUSE_AFTER_BALANCE_READ;
    expect(results.filter((r) => r.replay)).toHaveLength(1);
    expect(await events(request.id)).toHaveLength(2);
  });
});

describe("holiday changes", () => {
  it("recounts Ben's pending 7-11 Jun when 9 Jun becomes a holiday (5 to 4)", async () => {
    const request = await submit(ben, "2027-06-07", "2027-06-11");
    expect(request.workingDays).toBe(5);
    await addHoliday(hana, { date: "2027-06-09", name: "Test Day" });
    const [row] = await sql("SELECT working_days, version, revision, status FROM leave_requests WHERE id = $1", [request.id]);
    expect(row).toMatchObject({ working_days: 4, version: request.version + 1, revision: 1, status: "pending" });
    expect((await events(request.id)).at(-1)).toMatchObject({ from_status: "pending", to_status: "pending", note: "holiday change", actor_id: hana.userId });
    expect(await sql("SELECT 1 FROM audit_log WHERE entity_id = $1 AND action = 'leave.recalculated'", [request.id])).toHaveLength(1);
  });

  it("withdraws a 1-day request that becomes a holiday, with the reason in its history", async () => {
    const request = await submit(omar, "2027-06-16", "2027-06-16");
    await addHoliday(hana, { date: "2027-06-16", name: "Another Test Day" });
    const [row] = await sql("SELECT status FROM leave_requests WHERE id = $1", [request.id]);
    expect(row!.status).toBe("withdrawn");
    expect((await events(request.id)).at(-1)).toMatchObject({ from_status: "pending", to_status: "withdrawn", note: "All requested days are now holidays" });
  });

  it("leaves started approved leave alone", async () => {
    const past = await recordLeaveForEmployee(hana, { employeeId: ana.userId, startDate: "2027-01-11", endDate: "2027-01-12" });
    await addHoliday(hana, { date: "2027-01-12", name: "Late Test Day" });
    const [row] = await sql("SELECT working_days, version FROM leave_requests WHERE id = $1", [past.id]);
    expect(row).toEqual({ working_days: past.workingDays, version: past.version });
  });

  it("gives days back to approved future leave when a holiday is removed", async () => {
    const recorded = await recordLeaveForEmployee(hana, { employeeId: seedUserId("chen"), startDate: "2027-09-27", endDate: "2027-09-29" });
    expect(recorded.workingDays).toBe(2); // 27 Sep is Harvest Day
    const [holiday] = await sql("SELECT id FROM holidays WHERE date = '2027-09-27'");
    await deleteHoliday(hana, { id: holiday!.id });
    const [row] = await sql("SELECT working_days, status FROM leave_requests WHERE id = $1", [recorded.id]);
    expect(row).toEqual({ working_days: 3, status: "approved" });
  });

  it("keeps a request correct when a holiday and a submit race", async () => {
    process.env.TEST_PAUSE_AFTER_BALANCE_READ = "150";
    const outcomes = await Promise.all([
      submit(dana, "2027-12-13", "2027-12-17"),
      addHoliday(hana, { date: "2027-12-15", name: "Race Day" }),
    ]);
    delete process.env.TEST_PAUSE_AFTER_BALANCE_READ;
    const [row] = await sql("SELECT working_days FROM leave_requests WHERE id = $1", [(outcomes[0] as { id: string }).id]);
    expect(row!.working_days).toBe(4);
  });
});

describe("approvalQueue", () => {
  it("lists what the viewer may decide, oldest first, with who is off", async () => {
    const mine = await approvalQueue(mia, { page: 1 });
    expect(mine.rows.length).toBeGreaterThan(0);
    const names = new Set(mine.rows.map((row) => row.employeeName));
    expect(names.has("Omar Farouk")).toBe(false);
    expect(names.has("Mia Okafor")).toBe(false);
    const times = mine.rows.map((row) => row.submittedAt);
    expect([...times].sort()).toEqual(times);
    const hr = await approvalQueue(hana, { page: 1, scope: "all" });
    expect(hr.rows.some((row) => row.employeeName === "Omar Farouk")).toBe(true);
    expect(hr.rows.some((row) => row.employeeId === hana.userId)).toBe(false);
    expect((await approvalQueue(ana, { page: 1 })).rows).toEqual([]);
  });

  it("names teammates who are already off on overlapping dates", async () => {
    const request = await submit(dana, "2027-03-01", "2027-03-03");
    const queue = await approvalQueue(mia, { page: 1 });
    expect(queue.rows.find((row) => row.id === request.id)?.teammatesOff).toContain("Ana Silva");
  });
});
