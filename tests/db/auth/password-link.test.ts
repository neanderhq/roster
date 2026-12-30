import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getViewerFromHeaders } from "../../../lib/authz/viewer";
import { setEmailSender } from "../../../lib/email";
import { FakeSender } from "../../../lib/email/fake-sender";
import { resetEnvCache } from "../../../lib/env";
import { deactivateStaff, inviteStaff, passwordLink, reactivateStaff } from "../../../features/staff/service";
import { authRequest, headersWith, SEED_PASSWORD, seedUserId, setupAuthDatabase, signIn, state, viewerFor } from "./helpers";

setupAuthDatabase("roster_password_link");

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const ana = viewerFor("ana", "employee", "Ana Silva");
const NEW_PASSWORD = "a-brand-new-password-9";
const sql = async (text: string, values: unknown[] = []) => (await state.database.client.query(text, values)).rows;

/** `ses` without its settings is an app that was never given email. */
function email(state: "on" | "off") {
  if (state === "off") process.env.EMAIL_TRANSPORT = "ses";
  else delete process.env.EMAIL_TRANSPORT;
  resetEnvCache();
}
beforeAll(() => setEmailSender(new FakeSender()));
beforeEach(() => email("off"));
afterAll(() => {
  email("on");
  setEmailSender(null);
});

const tokenOf = (link: string) => new URL(link).searchParams.get("token")!;
const use = async (link: string, newPassword = NEW_PASSWORD) => (await authRequest("/reset-password", { body: { token: tokenOf(link), newPassword } })).status;
const canSignIn = async (key: string, password: string) => (await signIn(key, password)).response.status === 200;

describe("a password link from HR", () => {
  it("changes nothing until it is used, then works once and ends every session", async () => {
    const before = await signIn("ben");
    const link = await passwordLink(hana, seedUserId("ben"));
    expect(link.startsWith("http://localhost:3000/reset-password?token=")).toBe(true);
    expect(await canSignIn("ben", SEED_PASSWORD)).toBe(true);
    expect(await getViewerFromHeaders(headersWith(before.cookie))).not.toBeNull();
    expect(await use(link)).toBe(200);
    expect(await getViewerFromHeaders(headersWith(before.cookie))).toBeNull();
    expect(await canSignIn("ben", SEED_PASSWORD)).toBe(false);
    expect(await canSignIn("ben", NEW_PASSWORD)).toBe(true);
    expect(await use(link, "another-new-password-1")).toBe(400);
  });

  it("works for an hour, and a newer one stops the older", async () => {
    const id = seedUserId("dana");
    const first = await passwordLink(hana, id);
    const second = await passwordLink(hana, id);
    expect(await use(first)).toBe(400);
    const [row] = await sql("SELECT extract(epoch FROM expires_at - now()) AS left FROM verification WHERE value = $1", [id]);
    expect(Number(row.left)).toBeGreaterThan(3500);
    expect(Number(row.left)).toBeLessThanOrEqual(3600);
    await sql("UPDATE verification SET expires_at = now() - interval '1 second' WHERE value = $1", [id]);
    expect(await use(second)).toBe(400);
    expect(await canSignIn("dana", SEED_PASSWORD)).toBe(true);
  });

  it("is made by HR only, never for themselves, and only while email is off", async () => {
    const id = seedUserId("ana");
    for (const viewer of [mia, ana]) await expect(passwordLink(viewer, id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(passwordLink(hana, hana.userId)).rejects.toMatchObject({ code: "INVALID" });
    email("on");
    await expect(passwordLink(hana, id)).rejects.toMatchObject({ code: "INVALID" });
    email("off");
    expect(await passwordLink(hana, seedUserId("hugo"))).toContain("token=");
  });

  it("is refused for people who have not joined or are deactivated, and deactivating ends an open one", async () => {
    const invited = await inviteStaff(hana, { name: "Not Joined", email: "not.joined@roster.test", role: "employee" });
    await expect(passwordLink(hana, invited.staffId)).rejects.toMatchObject({ code: "INVALID" });
    const id = seedUserId("ana");
    const link = await passwordLink(hana, id);
    const version = async () => (await sql("SELECT version FROM staff WHERE user_id = $1", [id]))[0].version;
    await deactivateStaff(hana, { userId: id, version: await version(), reason: "Left the company", reassign: [] });
    expect(await use(link)).toBe(400);
    await expect(passwordLink(hana, id)).rejects.toMatchObject({ code: "INVALID" });
    await reactivateStaff(hana, { userId: id, version: await version() });
    expect(await use(link)).toBe(400);
    expect(await canSignIn("ana", SEED_PASSWORD)).toBe(true);
  });

  it("is on record with who made it for whom, without the link", async () => {
    const id = seedUserId("mia");
    const token = tokenOf(await passwordLink(hana, id));
    const rows = await sql("SELECT * FROM audit_log WHERE entity_id = $1 AND action = 'staff.password_link_made'", [id]);
    expect(rows).toHaveLength(1);
    expect(rows[0].actor_id).toBe(hana.userId);
    expect(JSON.stringify(rows)).not.toContain(token);
  });
});
