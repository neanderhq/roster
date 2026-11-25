import { describe, expect, it } from "vitest";
import { getViewerFromHeaders } from "../../../lib/authz/viewer";
import { authRequest, freshIp, headersWith, seedUserId, signIn, state, setupAuthDatabase } from "./helpers";

setupAuthDatabase("roster_auth_signin");

const sql = (text: string, values: unknown[] = []) => state.database.client.query(text, values);

describe("sign-in", () => {
  it("returns 200 and a cookie for the right password, and the viewer is active", async () => {
    const { response, cookie } = await signIn("ana");
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie().join(";")).toContain("better-auth.session_token");
    const viewer = await getViewerFromHeaders(headersWith(cookie));
    expect(viewer).toMatchObject({ userId: seedUserId("ana"), role: "employee", email: "ana@roster.test" });
  });

  it("returns 401 with a generic error for a wrong password and for an unknown email", async () => {
    const wrong = await signIn("ana", "not-the-password");
    expect(wrong.response.status).toBe(401);
    const unknown = await authRequest("/sign-in/email", { body: { email: "nobody@roster.test", password: "x".repeat(14) } });
    expect(unknown.status).toBe(401);
    expect(await wrong.response.json()).toEqual(await unknown.json());
  });

  it("throttles the 6th attempt within a minute from one address", async () => {
    const ip = freshIp();
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      statuses.push((await signIn("ben", "wrong-password-here", ip)).response.status);
    }
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses[5]).toBe(429);
  });

  it("refuses public sign-up", async () => {
    const response = await authRequest("/sign-up/email", {
      body: { email: "new@roster.test", name: "New", password: "a-long-enough-password" },
    });
    expect(response.ok).toBe(false);
    const { rows } = await sql(`SELECT 1 FROM "user" WHERE email = 'new@roster.test'`);
    expect(rows).toHaveLength(0);
  });
});

describe("session lifetime", () => {
  it("returns null once the session has expired", async () => {
    const { cookie } = await signIn("dana");
    expect(await getViewerFromHeaders(headersWith(cookie))).not.toBeNull();
    await sql(`UPDATE session SET expires_at = now() - interval '1 minute' WHERE user_id = $1`, [seedUserId("dana")]);
    expect(await getViewerFromHeaders(headersWith(cookie))).toBeNull();
  });

  it("returns null for the old cookie after sign-out", async () => {
    const { cookie } = await signIn("eli");
    expect(await getViewerFromHeaders(headersWith(cookie))).not.toBeNull();
    const response = await authRequest("/sign-out", { cookie });
    expect(response.status).toBe(200);
    expect(await getViewerFromHeaders(headersWith(cookie))).toBeNull();
  });

  it("returns null on the next request after the user is banned", async () => {
    const { cookie } = await signIn("omar");
    expect(await getViewerFromHeaders(headersWith(cookie))).not.toBeNull();
    await sql(`UPDATE "user" SET banned = true WHERE id = $1`, [seedUserId("omar")]);
    expect(await getViewerFromHeaders(headersWith(cookie))).toBeNull();
  });

  it("returns null when the staff row is deactivated", async () => {
    const { cookie } = await signIn("chen");
    expect(await getViewerFromHeaders(headersWith(cookie))).not.toBeNull();
    await sql(`UPDATE staff SET status = 'deactivated' WHERE user_id = $1`, [seedUserId("chen")]);
    expect(await getViewerFromHeaders(headersWith(cookie))).toBeNull();
  });

  it("has no viewer without a cookie", async () => {
    expect(await getViewerFromHeaders(new Headers())).toBeNull();
  });
});

describe("seeded people", () => {
  it("cannot sign in when deactivated and banned", async () => {
    const { response } = await signIn("max");
    expect(response.ok).toBe(false);
  });

  it("stores lower-case emails only", async () => {
    await expect(
      sql(`INSERT INTO "user" (id, name, email, role) VALUES ('x', 'X', 'Mixed@Roster.test', 'employee')`),
    ).rejects.toThrow(/user_email_lower/);
  });
});
