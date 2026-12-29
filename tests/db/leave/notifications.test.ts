import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setTestClock } from "../../../lib/clock";
import { FakeSender } from "../../../lib/email/fake-sender";
import { setEmailSender } from "../../../lib/email";
import { approveLeave, cancelLeave, rejectLeave, withdrawLeave } from "../../../features/approvals/service";
import { addHoliday } from "../../../features/holidays/service";
import { editLeave, recordLeaveForEmployee, submitLeave } from "../../../features/leave/service";
import { seedUserId, setupAuthDatabase, state, viewerFor } from "../auth/helpers";

setupAuthDatabase("roster_leave_notifications");

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const ana = viewerFor("ana", "employee", "Ana Silva");
const ben = viewerFor("ben", "employee", "Ben Carter");
const dana = viewerFor("dana", "employee", "Dana Haile");
const eli = viewerFor("eli", "employee", "Eli Cohen");
const omar = viewerFor("omar", "employee", "Omar Farouk");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sql = async (text: string, values: unknown[] = []) => (await state.database.client.query(text, values)).rows as Record<string, any>[];

const sender = new FakeSender();
beforeAll(() => setEmailSender(sender));
beforeEach(() => {
  setTestClock({ now: () => new Date("2027-02-01T09:00:00.000Z") });
  sender.reset();
});
afterAll(() => {
  setEmailSender(null);
  setTestClock(null);
});

const submit = (viewer: typeof ana, startDate: string, endDate: string, extra: Record<string, unknown> = {}) =>
  submitLeave(viewer, { startDate, endDate, idempotencyKey: randomUUID(), ...extra });

const outboxFor = (requestId: string) => sql("SELECT kind, to_email, status, idempotency_key FROM email_outbox WHERE idempotency_key LIKE $1 ORDER BY to_email, kind", [`%${requestId}%`]);
const sentKinds = () => sender.sent.map((record) => `${record.message.kind}>${record.message.to}`).sort();

describe("one email per transition", () => {
  it("sends a request to the manager, then the decision to the employee: two emails in all", async () => {
    const request = await submit(ana, "2027-03-01", "2027-03-05");
    expect(sentKinds()).toEqual(["request_submitted>mia@roster.test"]);
    await approveLeave(mia, { requestId: request.id, version: request.version });
    expect(sentKinds()).toEqual(["request_approved>ana@roster.test", "request_submitted>mia@roster.test"]);
    expect((await outboxFor(request.id)).every((row) => row.status === "sent")).toBe(true);
  });

  it("queues nothing more for a replayed approval", async () => {
    const request = await submit(ben, "2027-04-12", "2027-04-14");
    await approveLeave(mia, { requestId: request.id, version: request.version });
    const before = (await outboxFor(request.id)).length;
    expect(await approveLeave(mia, { requestId: request.id, version: request.version })).toMatchObject({ replay: true });
    expect((await outboxFor(request.id)).length).toBe(before);
  });

  it("keys each email by request, revision, status and recipient", async () => {
    const request = await submit(dana, "2027-05-03", "2027-05-04");
    const [row] = await outboxFor(request.id);
    expect(row!.idempotency_key).toBe(`request:${request.id}:1:pending:${seedUserId("mia")}`);
  });

  it("tells the employee about a rejection", async () => {
    const request = await submit(dana, "2027-06-14", "2027-06-15");
    await rejectLeave(mia, { requestId: request.id, version: request.version, note: "Release week" });
    expect(sentKinds()).toContain("request_rejected>dana@roster.test");
  });

  it("tells the approver about an edit and about a withdrawal", async () => {
    const request = await submit(omar, "2027-07-05", "2027-07-06");
    sender.reset();
    const edited = await editLeave(omar, { requestId: request.id, version: request.version, startDate: "2027-07-05", endDate: "2027-07-07" });
    expect(sentKinds()).toEqual(["request_changed>oscar@roster.test"]);
    sender.reset();
    await withdrawLeave(omar, { requestId: request.id, version: edited.version });
    expect(sentKinds()).toEqual(["request_withdrawn>oscar@roster.test"]);
  });

  it("tells the employee and their manager when HR cancels approved leave", async () => {
    const request = await recordLeaveForEmployee(hana, { employeeId: ana.userId, startDate: "2027-08-02", endDate: "2027-08-03" });
    expect(sentKinds()).toEqual(["leave_recorded>ana@roster.test"]);
    sender.reset();
    await cancelLeave(hana, { requestId: request.id, version: request.version, reason: "Project deadline" });
    expect(sentKinds()).toEqual(["leave_cancelled_by_hr>ana@roster.test", "leave_cancelled_by_hr>mia@roster.test"]);
  });

  it("tells the approver when the requester cancels their own leave, and not the requester", async () => {
    const request = await submit(ana, "2027-09-06", "2027-09-07");
    await approveLeave(mia, { requestId: request.id, version: request.version });
    sender.reset();
    const approved = (await sql("SELECT version FROM leave_requests WHERE id = $1", [request.id]))[0]!;
    await cancelLeave(ana, { requestId: request.id, version: approved.version });
    expect(sentKinds()).toEqual(["leave_cancelled>mia@roster.test"]);
  });

  it("tells the employee and approver when a holiday withdraws a request", async () => {
    await submit(ben, "2027-10-12", "2027-10-12");
    sender.reset();
    await addHoliday(hana, { date: "2027-10-12", name: "Notice Day" });
    expect(sentKinds()).toEqual(["leave_auto_withdrawn>ben@roster.test", "leave_auto_withdrawn>mia@roster.test"]);
  });

  it("tells the approver when a holiday changes the days of a request", async () => {
    await submit(dana, "2027-11-08", "2027-11-12");
    sender.reset();
    await addHoliday(hana, { date: "2027-11-10", name: "Recount Day" });
    expect(sentKinds()).toEqual(["request_changed>mia@roster.test"]);
  });
});

describe("recipients for the HR fallback", () => {
  it("goes to the configured fallback approver only", async () => {
    await submit(eli, "2027-10-04", "2027-10-07");
    expect(sentKinds()).toEqual(["request_submitted>hana@roster.test"]);
  });

  it("goes to every other active HR admin when none is configured", async () => {
    await sql("UPDATE company_settings SET fallback_approver_id = NULL");
    try {
      await submit(eli, "2027-12-06", "2027-12-07");
      expect(sentKinds()).toEqual(["request_submitted>hana@roster.test", "request_submitted>hugo@roster.test"]);
    } finally {
      await sql("UPDATE company_settings SET fallback_approver_id = $1", [seedUserId("hana")]);
    }
  });

  it("leaves the requester out when an HR admin submits", async () => {
    await submit(hana, "2027-12-13", "2027-12-14");
    expect(sentKinds()).toEqual(["request_submitted>hugo@roster.test"]);
  });
});

describe("email contents", () => {
  it("never contains note text, and links use the APP_URL host", async () => {
    const request = await submit(ana, "2027-12-20", "2027-12-21", { note: "SECRET-NOTE-123" });
    await rejectLeave(mia, { requestId: request.id, version: request.version, note: "SECRET-NOTE-456" });
    expect(sender.sent.length).toBeGreaterThanOrEqual(2);
    for (const { message } of sender.sent) {
      for (const text of [message.html, message.text, message.subject]) {
        expect(text).not.toContain("SECRET-NOTE");
      }
      expect(message.html).toContain("http://localhost:3000/leave/");
    }
    const rejection = sender.sent.find((record) => record.message.kind === "request_rejected")!;
    expect(rejection.message.text).toContain("The reason is available in Neander Employee Directory & Leave");
    // The outbox keeps no payload once an email is sent, and never held a note.
    const payloads = await sql("SELECT payload::text AS payload FROM email_outbox WHERE payload IS NOT NULL");
    for (const row of payloads) expect(row.payload).not.toContain("SECRET-NOTE");
  });
});
