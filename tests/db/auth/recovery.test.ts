import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getViewerFromHeaders } from "../../../lib/authz/viewer";
import { setEmailSender } from "../../../lib/email";
import { FakeSender } from "../../../lib/email/fake-sender";
import { renderEmail } from "../../../lib/email/render";
import { authRequest, freshIp, headersWith, SEED_PASSWORD, signIn, state, setupAuthDatabase } from "./helpers";

setupAuthDatabase("roster_auth_recovery");

const fake = new FakeSender();
const sql = (text: string, values: unknown[] = []) => state.database.client.query(text, values);
const NEW_PASSWORD = "a-brand-new-password-9";

beforeAll(() => setEmailSender(fake));
afterAll(() => {
  vi.useRealTimers();
  setEmailSender(null);
});
beforeEach(async () => {
  fake.reset();
  await sql("DELETE FROM email_outbox");
});

const requestReset = (email: string, ip = freshIp()) =>
  authRequest("/request-password-reset", { body: { email, redirectTo: "/reset-password" }, ip });

/** The token in the most recent reset email, taken from its link. */
function tokenFromLastEmail(): string {
  const html = fake.sent.at(-1)!.message.html;
  const match = /reset-password\/([A-Za-z0-9]+)\?callbackURL/.exec(html);
  if (!match) throw new Error("no reset link in the last email");
  return match[1]!;
}

const resetWith = (token: string, newPassword = NEW_PASSWORD) =>
  authRequest("/reset-password", { body: { token, newPassword } });

describe("forgot password", () => {
  it("emails a reset link built on APP_URL to an active user", async () => {
    const response = await requestReset("dana@roster.test");
    expect(response.status).toBe(200);
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0]!.message.to).toBe("dana@roster.test");
    expect(fake.sent[0]!.message.html).toContain("http://localhost:3000/api/auth/reset-password/");
    expect(fake.sent[0]!.message.text).toContain("expires in 1 hour");
  });

  it("gives the same response for an unknown email and a deactivated user, and sends nothing", async () => {
    const unknown = await requestReset("nobody@roster.test");
    const deactivated = await requestReset("max@roster.test");
    expect(unknown.status).toBe(deactivated.status);
    expect(await unknown.json()).toEqual(await deactivated.json());
    expect(fake.sent).toHaveLength(0);
    expect((await sql("SELECT 1 FROM email_outbox")).rows).toHaveLength(0);
  });

  it("rejects the 4th request from one address within an hour", async () => {
    const ip = freshIp();
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 4; attempt += 1) statuses.push((await requestReset("nobody@roster.test", ip)).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
  });
});

describe("resetting", () => {
  it("invalidates every earlier session, accepts the new password and sends a changed notice", async () => {
    const first = await signIn("ana");
    const second = await signIn("ana");
    expect(await getViewerFromHeaders(headersWith(first.cookie))).not.toBeNull();
    await requestReset("ana@roster.test");
    const reset = await resetWith(tokenFromLastEmail());
    expect(reset.status).toBe(200);
    expect(await getViewerFromHeaders(headersWith(first.cookie))).toBeNull();
    expect(await getViewerFromHeaders(headersWith(second.cookie))).toBeNull();

    expect((await signIn("ana", SEED_PASSWORD)).response.ok).toBe(false);
    expect((await signIn("ana", NEW_PASSWORD)).response.status).toBe(200);

    const changed = fake.sent.find((record) => record.message.subject === "Your Neander Employee Directory & Leave password was changed");
    expect(changed?.message.to).toBe("ana@roster.test");
    expect(changed?.message.html).not.toContain("href=");
  });

  it("refuses a used token", async () => {
    await requestReset("ben@roster.test");
    const token = tokenFromLastEmail();
    expect((await resetWith(token)).status).toBe(200);
    expect((await resetWith(token, "another-brand-new-password-1")).status).toBe(400);
  });

  it("refuses a token one hour and one second after it was issued", async () => {
    await requestReset("eli@roster.test");
    const token = tokenFromLastEmail();
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 3600 * 1000 + 1000 });
    try {
      expect((await resetWith(token)).status).toBe(400);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses a too-short new password and an unknown token", async () => {
    await requestReset("omar@roster.test");
    expect((await resetWith(tokenFromLastEmail(), "short")).status).toBe(400);
    expect((await resetWith("not-a-token")).status).toBe(400);
  });
});

describe("changing the password", () => {
  it("revokes other sessions but keeps the current one", async () => {
    const current = await signIn("chen");
    const other = await signIn("chen");
    const response = await authRequest("/change-password", {
      cookie: current.cookie,
      body: { currentPassword: SEED_PASSWORD, newPassword: NEW_PASSWORD, revokeOtherSessions: true },
    });
    expect(response.status).toBe(200);
    // Changing the password rotates the current session's cookie, so use the fresh one.
    const refreshed = response.headers.getSetCookie().length > 0 ? response.headers.getSetCookie().map((l) => l.split(";")[0]).join("; ") : current.cookie;
    expect(await getViewerFromHeaders(headersWith(refreshed))).not.toBeNull();
    expect(await getViewerFromHeaders(headersWith(other.cookie))).toBeNull();
  });

  it("refuses a wrong current password", async () => {
    const current = await signIn("mia");
    const response = await authRequest("/change-password", {
      cookie: current.cookie,
      body: { currentPassword: "not-my-password-123", newPassword: NEW_PASSWORD, revokeOtherSessions: true },
    });
    expect(response.status).toBe(400);
  });
});

describe("rendered emails", () => {
  it("point at the APP_URL host and carry no notes", async () => {
    const link = "http://localhost:3000/api/auth/reset-password/abc?callbackURL=%2Freset-password";
    const reset = await renderEmail("password_reset", { link });
    expect(reset.html).toContain("localhost:3000");
    expect(reset.text).toContain("localhost:3000");
    const changed = await renderEmail("password_changed", {});
    expect(changed.html).not.toContain("href=");
    expect(changed.text).not.toMatch(/https?:/);
    const invitation = await renderEmail("invitation", { inviter: "Hana Tesfaye", link: "http://localhost:3000/invite/abc" });
    expect(invitation.html).toContain("localhost:3000/invite/abc");
    for (const email of [reset, changed, invitation]) expect(email.html + email.text).not.toMatch(/note/i);
  });
});
