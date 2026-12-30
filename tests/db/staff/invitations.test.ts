import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setTestClock } from "../../../lib/clock";
import { setEmailSender } from "../../../lib/email";
import { FakeSender } from "../../../lib/email/fake-sender";
import { drainOutbox } from "../../../lib/email/outbox";
import { resetEnvCache } from "../../../lib/env";
import { emailCounts, listProblemEmails } from "../../../features/email-admin/queries";
import { retryAllFailed } from "../../../features/email-admin/service";
import { pendingInvitations } from "../../../features/home/queries";
import { acceptInvitation, createDepartment, invitationLink, invitationResult, inviteStaff, lookupInvitation, removeInvited, resendInvite, revokeInvite } from "../../../features/staff/service";
import { loadOpenInvitation } from "../../../features/staff/queries";
import { seedUserId, setupAuthDatabase, state, viewerFor } from "../auth/helpers";

setupAuthDatabase("roster_invitations");

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const ana = viewerFor("ana", "employee", "Ana Silva");
const fake = new FakeSender();
const sql = async (text: string, values: unknown[] = []) => (await state.database.client.query(text, values)).rows;

/** `ses` without its settings is an app that was never given email. */
function email(state: "on" | "off") {
  if (state === "off") process.env.EMAIL_TRANSPORT = "ses";
  else delete process.env.EMAIL_TRANSPORT;
  resetEnvCache();
}
const at = (iso: string) => setTestClock({ now: () => new Date(iso) });

beforeAll(() => setEmailSender(fake));
afterAll(() => {
  email("on");
  setTestClock(null);
  setEmailSender(null);
});
beforeEach(() => {
  email("on");
  at("2027-03-01T09:00:00.000Z");
  fake.reset();
});

let counter = 0;
const invite = (more: object = {}) => {
  counter += 1;
  return inviteStaff(hana, { name: `New Person ${counter}`, email: `new.person${counter}@roster.test`, role: "employee", ...more });
};
const tokenOf = (link: string) => link.split("/invite/")[1]!;
const accept = (link: string) => acceptInvitation({ token: tokenOf(link), password: "A-long-test-password-1", confirmation: "A-long-test-password-1", ip: `203.0.113.${(counter += 1)}` });
const emailOf = async (invitationId: string) => (await sql("SELECT status, payload, last_error FROM email_outbox WHERE idempotency_key = $1", [`invite:${invitationId}`]))[0];

describe("what the invite form asks for", () => {
  it("is saved in full and is still there after a new invitation and after joining", async () => {
    const department = await createDepartment(hana, "Invitation tests");
    const created = await invite({ jobTitle: "Senior Designer", role: "manager", departmentId: department.id, managerId: seedUserId("mia"), workingWeekdays: "1234", startDate: "2027-04-05" });
    const saved = () => sql(`SELECT u.role, s.job_title, s.department_id, s.manager_id, s.working_weekdays, s.start_date::text FROM staff s JOIN "user" u ON u.id = s.user_id WHERE s.user_id = $1`, [created.staffId]);
    const expected = [{ role: "manager", job_title: "Senior Designer", department_id: department.id, manager_id: seedUserId("mia"), working_weekdays: "1234", start_date: "2027-04-05" }];
    expect(await saved()).toEqual(expected);
    const again = await resendInvite(hana, created.staffId);
    expect(await saved()).toEqual(expected);
    expect((await accept(`x/invite/${again.token}`)).ok).toBe(true);
    expect(await saved()).toEqual(expected);
  });
});

describe("email is on", () => {
  it("says the invitation was sent, and gives no link", async () => {
    const created = await invite();
    expect(await invitationResult(created)).toMatchObject({ delivery: "sent" });
    await expect(invitationLink(hana, created.staffId)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("says it is still waiting when sending fails, and the copied link is the one in the email", async () => {
    fake.failNext(1);
    const created = await invite();
    expect(await invitationResult(created)).toMatchObject({ delivery: "waiting" });
    const link = await invitationLink(hana, created.staffId);
    at("2027-03-01T09:10:00.000Z");
    await drainOutbox();
    expect(fake.sent.at(-1)!.message.text).toContain(tokenOf(link));
    expect(await lookupInvitation(tokenOf(link))).not.toBeNull();
  });

  it("never sends the email of an invitation that was cancelled, replaced, used or removed", async () => {
    for (const end of [
      (id: string) => revokeInvite(hana, id),
      (id: string) => resendInvite(hana, id),
      async (id: string) => accept(await invitationLink(hana, id)),
      (id: string) => removeInvited(hana, { userId: id, version: 1 }),
    ]) {
      fake.failNext(1);
      const created = await invite();
      await end(created.staffId);
      expect(await emailOf(created.invitationId)).toBeUndefined();
    }
  });

  it("drops an email that nobody tried to send for days", async () => {
    fake.failNext(1);
    const created = await invite();
    at("2027-03-05T09:00:00.000Z");
    fake.reset();
    await drainOutbox();
    expect(fake.sent).toHaveLength(0);
    expect(await emailOf(created.invitationId)).toMatchObject({ status: "dead", payload: null });
    expect(await loadOpenInvitation(created.staffId)).toMatchObject({ delivery: "unsent" });
  });
});

describe("email is off", () => {
  it("says so, and the copied link lets the person join", async () => {
    email("off");
    const created = await invite();
    expect(await invitationResult(created)).toMatchObject({ delivery: "unsent" });
    expect(await emailOf(created.invitationId)).toEqual({ status: "dead", payload: null, last_error: "Email is not set up" });
    expect((await pendingInvitations(hana, 50)).rows.find((row) => row.id === created.staffId)).toMatchObject({ delivery: "unsent" });
    const link = await invitationLink(hana, created.staffId);
    expect(await invitationLink(hana, created.staffId)).toBe(link);
    expect((await accept(link)).ok).toBe(true);
    await expect(invitationLink(hana, created.staffId)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("stops older links when a new one is made or the invitation is cancelled", async () => {
    email("off");
    const created = await invite();
    const first = await invitationLink(hana, created.staffId);
    await resendInvite(hana, created.staffId);
    const second = await invitationLink(hana, created.staffId);
    expect(await lookupInvitation(tokenOf(first))).toBeNull();
    expect(await lookupInvitation(tokenOf(second))).not.toBeNull();
    await revokeInvite(hana, created.staffId);
    expect(await lookupInvitation(tokenOf(second))).toBeNull();
    await expect(invitationLink(hana, created.staffId)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("replaces an invitation from before links could be shown again", async () => {
    email("off");
    const created = await invite();
    await sql("UPDATE invitations SET token_hash = repeat('a', 64) WHERE id = $1", [created.invitationId]);
    expect(await lookupInvitation(tokenOf(await invitationLink(hana, created.staffId)))).not.toBeNull();
  });

  it("gives the link to HR only and writes neither link nor token to the audit log", async () => {
    email("off");
    const created = await invite();
    for (const viewer of [mia, ana]) await expect(invitationLink(viewer, created.staffId)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const token = tokenOf(await invitationLink(hana, created.staffId));
    const log = JSON.stringify(await sql("SELECT * FROM audit_log WHERE entity_id = $1", [created.staffId]));
    expect(log).toContain("staff.invite_link_copied");
    expect(log).not.toContain(token);
  });

  it("shows stuck emails as not delivered and does not send them when email is switched on", async () => {
    fake.failNext(2);
    const created = await invite();
    const stuck = await invite();
    await sql("UPDATE email_outbox SET status = 'sending', locked_until = now() WHERE idempotency_key = $1", [`invite:${stuck.invitationId}`]);
    email("off");
    expect(await emailCounts(hana)).toMatchObject({ pending: 0, sending: 0, failed: 0 });
    expect((await listProblemEmails(hana)).every((row) => row.status === "dead" && !row.retryable)).toBe(true);
    await expect(retryAllFailed(hana)).rejects.toMatchObject({ code: "INVALID" });
    await invite();
    email("on");
    at("2027-03-01T10:00:00.000Z");
    fake.reset();
    await drainOutbox({ limit: 50 });
    expect(fake.sent).toHaveLength(0);
    expect(await emailOf(created.invitationId)).toMatchObject({ status: "dead", payload: null });
  });
});
