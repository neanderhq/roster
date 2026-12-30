import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setTestClock } from "../../lib/clock";
import { setEmailSender } from "../../lib/email";
import { FakeSender } from "../../lib/email/fake-sender";
import { drainOutbox, enqueueEmail } from "../../lib/email/outbox";
import { registry } from "../../lib/email/templates/registry";
import { withTransaction } from "../../lib/db/tx";
import { afterPasswordChange } from "../../lib/auth/recovery";
import { approveLeave, cancelLeave, rejectLeave, withdrawLeave } from "../../features/approvals/service";
import { addHoliday } from "../../features/holidays/service";
import { queueReminders } from "../../features/leave/reminders";
import { editLeave, recordLeaveForEmployee, submitLeave } from "../../features/leave/service";
import { inviteStaff } from "../../features/staff/service";
import { seedCompany, seedUserId as id } from "../../scripts/seed-synthetic";
import { generateCompany } from "../fixtures/company";
import { APP_URL, authRequest, setupAuthDatabase, signIn, state, viewerFor } from "../db/auth/helpers";

// Gate F (email): every kind through FakeSender, and a transport that fails twice.
setupAuthDatabase("roster_gate_f", { seed: false });

const NOTE = "SECRET-NOTE-123";
const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const ben = viewerFor("ben", "employee", "Ben Carter");
const dana = viewerFor("dana", "employee", "Dana Haile");
let now = new Date("2027-02-01T09:00:00.000Z");
const sender = new FakeSender();

beforeAll(async () => {
  setEmailSender(sender);
  await seedCompany(state.database.client, generateCompany(), "acceptance");
  setTestClock({ now: () => now });
  // Mail the seeded history may still hold is not part of this scenario.
  await drainOutbox({ limit: 5000, budgetMs: 120_000 });
  await state.database.client.query("DELETE FROM email_outbox WHERE status <> 'sent'");
  sender.sent.splice(0);
}, 300_000);
afterAll(() => {
  setTestClock(null);
  setEmailSender(null);
});

const sentTo = (kind: string) => sender.sent.filter(({ message }) => message.kind === kind).map(({ message }) => message.to);
const version = async (requestId: string) => Number((await state.database.client.query("SELECT version FROM leave_requests WHERE id = $1", [requestId])).rows[0].version);

describe("F: every email kind", () => {
  it("reaches the right recipient, never carries a note, and links only to APP_URL", async () => {
    await inviteStaff(hana, { name: "New Person", email: "new.person.f@roster.test", role: "employee" });
    await authRequest("/request-password-reset", { body: { email: "ana@roster.test", redirectTo: "/reset-password" } });
    const { cookie } = await signIn("chen");
    const changed = await authRequest("/change-password", { cookie, body: { currentPassword: "Roster-Test-Password-1", newPassword: "Roster-Test-Password-2", revokeOtherSessions: true } });
    expect(changed.status).toBe(200);
    // What the account page's passwordChangedAction does after a successful change.
    await afterPasswordChange({ id: id("chen"), email: "chen@roster.test" });

    const submitted = await submitLeave(ben, { startDate: "2027-11-15", endDate: "2027-11-16", note: NOTE, idempotencyKey: randomUUID() });
    await approveLeave(mia, { requestId: submitted.id, version: await version(submitted.id) });
    await editLeave(ben, { requestId: submitted.id, version: await version(submitted.id), startDate: "2027-11-15", endDate: "2027-11-17", note: NOTE });
    await rejectLeave(mia, { requestId: submitted.id, version: await version(submitted.id), note: NOTE });
    const recorded = await recordLeaveForEmployee(hana, { employeeId: id("dana"), startDate: "2027-01-11", endDate: "2027-01-12", note: NOTE });
    await cancelLeave(hana, { requestId: recorded.id, version: await version(recorded.id), reason: NOTE });
    const oneDay = await submitLeave(dana, { startDate: "2027-12-01", endDate: "2027-12-01", note: NOTE, idempotencyKey: randomUUID() });
    await addHoliday(hana, { date: "2027-12-01", name: "Gate F holiday" });
    expect((await state.database.client.query("SELECT status FROM leave_requests WHERE id = $1", [oneDay.id])).rows[0].status).toBe("withdrawn");
    await withTransaction((tx) => enqueueEmail(tx, { kind: "test", to: "hana@roster.test", payload: { link: `${APP_URL}/` }, idempotencyKey: `gate-f:${randomUUID()}` }));
    await drainOutbox({ limit: 200, budgetMs: 30_000 });

    expect(sentTo("invitation")).toEqual(["new.person.f@roster.test"]);
    expect(sentTo("password_reset")).toEqual(["ana@roster.test"]);
    expect(sentTo("password_changed")).toEqual(["chen@roster.test"]);
    expect(sentTo("request_submitted")).toContain("mia@roster.test");
    expect(sentTo("request_approved")).toEqual(["ben@roster.test"]);
    expect(sentTo("request_changed")).toContain("mia@roster.test");
    expect(sentTo("request_rejected")).toEqual(["ben@roster.test"]);
    expect(sentTo("leave_recorded")).toEqual(["dana@roster.test"]);
    expect(sentTo("leave_cancelled_by_hr")).toEqual(expect.arrayContaining(["dana@roster.test", "mia@roster.test"]));
    expect(sentTo("leave_auto_withdrawn")).toContain("dana@roster.test");
    expect(sentTo("test")).toEqual(["hana@roster.test"]);

    // What the employee takes back, and a request that waits for days.
    const withdrawn = await submitLeave(dana, { startDate: "2027-12-06", endDate: "2027-12-06", note: NOTE, idempotencyKey: randomUUID() });
    await withdrawLeave(dana, { requestId: withdrawn.id, version: await version(withdrawn.id) });
    const cancelled = await submitLeave(dana, { startDate: "2027-12-07", endDate: "2027-12-07", note: NOTE, idempotencyKey: randomUUID() });
    await approveLeave(mia, { requestId: cancelled.id, version: await version(cancelled.id) });
    await cancelLeave(dana, { requestId: cancelled.id, version: await version(cancelled.id), reason: NOTE });
    await submitLeave(dana, { startDate: "2027-12-08", endDate: "2027-12-08", note: NOTE, idempotencyKey: randomUUID() });
    now = new Date(now.getTime() + 4 * 24 * 60 * 60_000);
    await queueReminders();
    await drainOutbox({ limit: 200, budgetMs: 30_000 });
    expect(sentTo("request_withdrawn")).toEqual(["mia@roster.test"]);
    expect(sentTo("leave_cancelled")).toEqual(["mia@roster.test"]);
    expect(sentTo("request_reminder")).toContain("mia@roster.test");
    expect(new Set(sender.sent.map(({ message }) => message.kind))).toEqual(new Set(Object.keys(registry)));

    const origin = new URL(APP_URL).origin;
    for (const { message } of sender.sent) {
      for (const text of [message.subject, message.text, message.html]) expect(text, message.kind).not.toContain(NOTE);
      const links = [...(message.text.match(/https?:\/\/[^\s"'<>)]+/g) ?? []), ...[...message.html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]!)];
      for (const link of links) {
        expect(new URL(link).origin, `${message.kind}: ${link}`).toBe(origin);
      }
    }
  });
});

describe("F: a transport that fails twice", () => {
  it("sends the email once, after the business change was committed", async () => {
    sender.failNext(2);
    const before = sender.sent.length;
    const request = await submitLeave(dana, { startDate: "2027-12-13", endDate: "2027-12-14", idempotencyKey: randomUUID() });
    // The request is committed whatever the mail transport does.
    expect((await state.database.client.query("SELECT status FROM leave_requests WHERE id = $1", [request.id])).rows[0].status).toBe("pending");
    const key = `request:${request.id}:%`;
    const status = async () => (await state.database.client.query("SELECT status, attempts FROM email_outbox WHERE idempotency_key LIKE $1", [key])).rows[0];
    expect(await status()).toMatchObject({ status: "failed", attempts: 1 });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      now = new Date(now.getTime() + 2 * 60 * 60_000);
      await drainOutbox({ limit: 50, budgetMs: 10_000 });
    }
    expect(await status()).toMatchObject({ status: "sent", attempts: 3 });
    expect(sender.sent.length - before).toBe(1);
  });
});
