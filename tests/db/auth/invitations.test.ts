import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setTestClock } from "../../../lib/clock";
import { getViewerFromHeaders } from "../../../lib/authz/viewer";
import { setEmailSender } from "../../../lib/email";
import { FakeSender } from "../../../lib/email/fake-sender";
import { withTransaction } from "../../../lib/db/tx";
import {
  acceptInvitation,
  createInvite,
  inviteStaff,
  lookupInvitation,
  resendInvite,
  revokeInvite,
} from "../../../features/staff/service";
import { authRequest, cookieFrom, freshIp, headersWith, state, setupAuthDatabase, viewerFor } from "./helpers";

setupAuthDatabase("roster_auth_invites");

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const fake = new FakeSender();
const T0 = new Date("2027-03-01T09:00:00.000Z");
let now = T0;
const sql = (text: string, values: unknown[] = []) => state.database.client.query(text, values);
const PASSWORD = "a-very-long-password-1";

beforeAll(() => setEmailSender(fake));
afterAll(() => {
  setTestClock(null);
  setEmailSender(null);
});
beforeEach(() => {
  now = T0;
  setTestClock({ now: () => now });
  fake.reset();
});

let counter = 0;
const invite = (overrides: Record<string, unknown> = {}) => {
  counter += 1;
  return inviteStaff(hana, { name: `New Person ${counter}`, email: `New.Person${counter}@Roster.test`, role: "employee", ...overrides });
};
const accept = (token: string, ip = freshIp(), password = PASSWORD, confirmation = password) =>
  acceptInvitation({ token, password, confirmation, ip });

describe("inviting", () => {
  it("creates user, staff, invitation and an outbox row, and sends the email after commit", async () => {
    const created = await invite();
    const user = (await sql(`SELECT email, email_verified, role FROM "user" WHERE id = $1`, [created.staffId])).rows[0];
    expect(user).toMatchObject({ email: expect.stringMatching(/^new\.person\d+@roster\.test$/), email_verified: false, role: "employee" });
    const staff = (await sql(`SELECT status FROM staff WHERE user_id = $1`, [created.staffId])).rows[0];
    expect(staff.status).toBe("invited");
    expect((await sql(`SELECT 1 FROM account WHERE user_id = $1`, [created.staffId])).rows).toHaveLength(0);
    expect((await sql(`SELECT 1 FROM invitations WHERE id = $1`, [created.invitationId])).rows).toHaveLength(1);
    const outbox = (await sql(`SELECT idempotency_key, status FROM email_outbox WHERE id = $1`, [created.emailId])).rows[0];
    expect(outbox).toEqual({ idempotency_key: `invite:${created.invitationId}`, status: "sent" });
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0]!.message.html).toContain(`http://localhost:3000/invite/${created.token}`);
    expect(fake.sent[0]!.message.subject).toBe("Hana Tesfaye invited you to Neander Employee Directory & Leave");
  });

  it("leaves nothing behind when the transaction rolls back", async () => {
    const before = (await sql(`SELECT (SELECT count(*) FROM "user") u, (SELECT count(*) FROM staff) s, (SELECT count(*) FROM invitations) i, (SELECT count(*) FROM email_outbox) o`)).rows[0];
    await expect(
      withTransaction(async (tx) => {
        await createInvite(tx, hana, { name: "Rolled Back", email: "rolled.back@roster.test", role: "employee" });
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    const after = (await sql(`SELECT (SELECT count(*) FROM "user") u, (SELECT count(*) FROM staff) s, (SELECT count(*) FROM invitations) i, (SELECT count(*) FROM email_outbox) o`)).rows[0];
    expect(after).toEqual(before);
  });

  it("writes a staff.invited audit row", async () => {
    const created = await invite();
    const rows = (await sql(`SELECT actor_id, action FROM audit_log WHERE entity_id = $1`, [created.staffId])).rows;
    expect(rows).toEqual([{ actor_id: hana.userId, action: "staff.invited" }]);
  });

  it("is refused for anyone who is not an HR admin", async () => {
    await expect(
      inviteStaff(viewerFor("ana", "employee"), { name: "X Y", email: "x.y@roster.test", role: "employee" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("rejects a duplicate email and a bad manager", async () => {
    await expect(inviteStaff(hana, { name: "Dup", email: "ANA@roster.test", role: "employee" })).rejects.toMatchObject({ code: "DUPLICATE" });
    await expect(
      inviteStaff(hana, { name: "Bad", email: "bad.manager@roster.test", role: "employee", managerId: "seed-ana" }),
    ).rejects.toMatchObject({ code: "INVALID" });
  });

  it("cannot sign in before accepting", async () => {
    const created = await invite();
    const email = (await sql(`SELECT email FROM "user" WHERE id = $1`, [created.staffId])).rows[0].email;
    const response = await authRequest("/sign-in/email", { body: { email, password: PASSWORD } });
    expect(response.ok).toBe(false);
  });
});

describe("accepting", () => {
  it("sets the password, activates the account and lets the person sign in", async () => {
    const created = await invite();
    const result = await accept(created.token);
    expect(result).toMatchObject({ ok: true, userId: created.staffId });
    const staff = (await sql(`SELECT status, activated_at FROM staff WHERE user_id = $1`, [created.staffId])).rows[0];
    expect(staff.status).toBe("active");
    expect(staff.activated_at).not.toBeNull();
    expect((await sql(`SELECT email_verified FROM "user" WHERE id = $1`, [created.staffId])).rows[0].email_verified).toBe(true);
    const signedIn = await authRequest("/sign-in/email", {
      body: { email: (result as { email: string }).email, password: PASSWORD },
    });
    expect(signedIn.status).toBe(200);
    expect(await getViewerFromHeaders(headersWith(cookieFrom(signedIn)))).toMatchObject({ userId: created.staffId });
    const audit = (await sql(`SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY id`, [created.staffId])).rows.map((r) => r.action);
    expect(audit).toEqual(["staff.invited", "staff.activated"]);
  });

  it("refuses a second acceptance with the same token", async () => {
    const created = await invite();
    expect((await accept(created.token)).ok).toBe(true);
    expect(await accept(created.token)).toMatchObject({ ok: false, reason: "invalid_link" });
    expect(await lookupInvitation(created.token)).toBeNull();
  });

  it("refuses an unknown token with the same message as a used one", async () => {
    const unknown = await accept("not-a-real-token");
    const created = await invite();
    await accept(created.token);
    const used = await accept(created.token);
    expect(unknown).toEqual(used);
  });

  it("refuses an expired token, seven days and one second after it was created", async () => {
    const created = await invite();
    now = new Date(T0.getTime() + 7 * 86_400_000 - 1000);
    expect(await lookupInvitation(created.token)).not.toBeNull();
    now = new Date(T0.getTime() + 7 * 86_400_000 + 1000);
    expect(await lookupInvitation(created.token)).toBeNull();
    expect(await accept(created.token)).toMatchObject({ ok: false, reason: "invalid_link" });
  });

  it("refuses a revoked token", async () => {
    const created = await invite();
    await revokeInvite(hana, created.staffId);
    expect(await accept(created.token)).toMatchObject({ ok: false, reason: "invalid_link" });
    const audit = (await sql(`SELECT action FROM audit_log WHERE entity_id = $1`, [created.staffId])).rows.map((r) => r.action);
    expect(audit).toContain("staff.invite_revoked");
  });

  it("revokes the old link when the invite is resent", async () => {
    const created = await invite();
    const resent = await resendInvite(hana, created.staffId);
    expect(resent.token).not.toBe(created.token);
    expect(await accept(created.token)).toMatchObject({ ok: false, reason: "invalid_link" });
    expect(fake.sent).toHaveLength(2);
    expect((await accept(resent.token)).ok).toBe(true);
  });

  it("validates the password before touching the invitation", async () => {
    const created = await invite();
    expect(await accept(created.token, freshIp(), "short")).toMatchObject({ ok: false, reason: "invalid_password" });
    expect(await accept(created.token, freshIp(), PASSWORD, "different-password-1")).toMatchObject({ ok: false, reason: "invalid_password" });
    expect(await lookupInvitation(created.token)).not.toBeNull();
  });

  it("throttles the 11th attempt within 15 minutes from one address, then recovers", async () => {
    const ip = freshIp();
    const reasons: string[] = [];
    for (let attempt = 0; attempt < 11; attempt += 1) {
      const result = await accept(`guess-${attempt}`, ip);
      reasons.push(result.ok ? "ok" : result.reason);
    }
    expect(reasons.slice(0, 10).every((reason) => reason === "invalid_link")).toBe(true);
    expect(reasons[10]).toBe("throttled");
    // The throttle does not stop a different address.
    expect(await accept("guess-x", freshIp())).toMatchObject({ reason: "invalid_link" });
    now = new Date(T0.getTime() + 16 * 60_000);
    expect(await accept("guess-later", ip)).toMatchObject({ reason: "invalid_link" });
  });
});
