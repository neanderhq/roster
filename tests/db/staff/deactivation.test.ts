import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setTestClock } from "../../../lib/clock";
import { getViewerFromHeaders } from "../../../lib/authz/viewer";
import { setEmailSender } from "../../../lib/email";
import { FakeSender } from "../../../lib/email/fake-sender";
import { DomainError } from "../../../lib/errors";
import { deactivateStaff, inviteStaff, reactivateStaff, updateStaff } from "../../../features/staff/service";
import { authRequest, headersWith, seedUserId, setupAuthDatabase, signIn, state, viewerFor } from "../auth/helpers";

setupAuthDatabase("roster_deactivation");

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const fake = new FakeSender();
const sql = (text: string, values: unknown[] = []) => state.database.client.query(text, values);

beforeAll(() => setEmailSender(fake));
afterAll(() => {
  setTestClock(null);
  setEmailSender(null);
});
beforeEach(() => {
  setTestClock({ now: () => new Date("2027-03-01T09:00:00.000Z") });
  fake.reset();
});

const version = async (key: string) => Number((await sql(`SELECT version FROM staff WHERE user_id = $1`, [seedUserId(key)])).rows[0].version);
const managerOf = async (key: string) => (await sql(`SELECT manager_id FROM staff WHERE user_id = $1`, [seedUserId(key)])).rows[0].manager_id;
const deactivate = async (key: string, reassign: Array<{ reportId: string; newManagerId: string | null }> = [], reason = "Left the company") =>
  deactivateStaff(hana, { userId: seedUserId(key), version: await version(key), reason, reassign });

const failure = async (promise: Promise<unknown>): Promise<DomainError> => {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    return error as DomainError;
  }
  throw new Error("expected a DomainError");
};

describe("deactivating", () => {
  it("ends sessions at once, blocks sign-in and writes an audit row", async () => {
    const { cookie, response } = await signIn("omar");
    expect(response.status).toBe(200);
    expect(await getViewerFromHeaders(headersWith(cookie))).not.toBeNull();

    await deactivate("omar");

    expect(await getViewerFromHeaders(headersWith(cookie))).toBeNull();
    const retry = await signIn("omar");
    expect(retry.response.status).not.toBe(200);
    const row = (await sql(`SELECT status, deactivated_at, deactivation_reason FROM staff WHERE user_id = $1`, [seedUserId("omar")])).rows[0];
    expect(row).toMatchObject({ status: "deactivated", deactivation_reason: "Left the company" });
    expect(row.deactivated_at).not.toBeNull();
    const audit = (await sql(`SELECT actor_id, after FROM audit_log WHERE action = 'staff.deactivated' AND entity_id = $1`, [seedUserId("omar")])).rows;
    expect(audit).toHaveLength(1);
    expect(audit[0].actor_id).toBe(hana.userId);
  });

  it("answers a password reset for the deactivated email the same way, with no outbox row", async () => {
    const before = Number((await sql(`SELECT count(*) FROM email_outbox`)).rows[0].count);
    const response = await authRequest("/request-password-reset", { body: { email: "omar@roster.test", redirectTo: "/reset-password" } });
    const unknown = await authRequest("/request-password-reset", { body: { email: "nobody@roster.test", redirectTo: "/reset-password" } });
    expect(response.status).toBe(unknown.status);
    expect(Number((await sql(`SELECT count(*) FROM email_outbox`)).rows[0].count)).toBe(before);
  });

  it("refuses when a direct report has no new manager chosen", async () => {
    const error = await failure(deactivate("mia", []));
    expect(error.code).toBe("INVALID");
    expect(await version("mia")).toBeGreaterThan(0);
    expect((await sql(`SELECT status FROM staff WHERE user_id = $1`, [seedUserId("mia")])).rows[0].status).toBe("active");
  });

  it("refuses a reason that is too short", async () => {
    expect((await failure(deactivate("ben", [], "no"))).code).toBe("INVALID");
  });

  it("moves reports to the chosen managers, and null leaves them with none", async () => {
    await deactivate(
      "mia",
      [
        { reportId: seedUserId("ana"), newManagerId: seedUserId("chen") },
        { reportId: seedUserId("ben"), newManagerId: null },
        { reportId: seedUserId("dana"), newManagerId: seedUserId("oscar") },
      ],
      "Moved on",
    );
    expect(await managerOf("ana")).toBe(seedUserId("chen"));
    expect(await managerOf("ben")).toBeNull();
    expect(await managerOf("dana")).toBe(seedUserId("oscar"));
    const audit = (await sql(`SELECT after FROM audit_log WHERE action = 'staff.deactivated' AND entity_id = $1`, [seedUserId("mia")])).rows[0];
    expect(audit.after.reassigned).toHaveLength(3);
  });

  it("refuses an inactive person as the new manager", async () => {
    const error = await failure(deactivate("oscar", await reportsOf("oscar", seedUserId("mia"))));
    expect(error.code).toBe("INVALID");
  });

  it("refuses a stale version", async () => {
    const error = await failure(deactivateStaff(hana, { userId: seedUserId("eli"), version: 999, reason: "Left", reassign: [] }));
    expect(error.code).toBe("STALE");
  });
});

async function reportsOf(key: string, newManagerId: string | null) {
  const rows = (await sql(`SELECT user_id FROM staff WHERE manager_id = $1 AND status <> 'deactivated'`, [seedUserId(key)])).rows;
  return rows.map((row) => ({ reportId: row.user_id as string, newManagerId }));
}

describe("reactivating", () => {
  it("restores sign-in for someone who has a password", async () => {
    await deactivate("chen", await reportsOf("chen", seedUserId("hana")));
    expect((await signIn("chen")).response.status).not.toBe(200);
    const result = await reactivateStaff(hana, { userId: seedUserId("chen"), version: await version("chen") });
    expect(result.invited).toBe(false);
    expect((await signIn("chen")).response.status).toBe(200);
    const actions = (await sql(`SELECT action FROM audit_log WHERE entity_id = $1 AND action LIKE 'staff.%activated' ORDER BY id`, [seedUserId("chen")])).rows.map((r) => r.action);
    expect(actions).toEqual(["staff.deactivated", "staff.reactivated"]);
  });

  it("issues an invitation to someone who never set a password", async () => {
    const created = await inviteStaff(hana, { name: "Never Joined", email: "never.joined@roster.test", role: "employee" });
    await sql(`UPDATE staff SET status = 'active' WHERE user_id = $1`, [created.staffId]);
    await sql(`DELETE FROM account WHERE user_id = $1`, [created.staffId]);
    const v = Number((await sql(`SELECT version FROM staff WHERE user_id = $1`, [created.staffId])).rows[0].version);
    await deactivateStaff(hana, { userId: created.staffId, version: v, reason: "Offer withdrawn", reassign: [] });
    fake.reset();
    const v2 = Number((await sql(`SELECT version FROM staff WHERE user_id = $1`, [created.staffId])).rows[0].version);
    const result = await reactivateStaff(hana, { userId: created.staffId, version: v2 });
    expect(result.invited).toBe(true);
    expect((await sql(`SELECT status FROM staff WHERE user_id = $1`, [created.staffId])).rows[0].status).toBe("invited");
    expect(fake.sent.map((s) => s.message.to)).toEqual(["never.joined@roster.test"]);
  });

  it("refuses to reactivate someone who is active", async () => {
    expect((await failure(reactivateStaff(hana, { userId: seedUserId("ana"), version: await version("ana") }))).code).toBe("INVALID");
  });
});

// Runs last: it changes who the HR admins are.
describe("the HR admin floor", () => {
  it("refuses deactivating the last active HR admin", async () => {
    await updateStaff(hana, {
      userId: seedUserId("hugo"),
      version: await version("hugo"),
      name: "Hugo Brandt",
      email: "hugo@roster.test",
      jobTitle: null,
      departmentId: null,
      managerId: null,
      role: "manager",
    });
    const error = await failure(
      deactivateStaff(hana, { userId: hana.userId, version: await version("hana"), reason: "Testing", reassign: await reportsOf("hana", seedUserId("hugo")) }),
    );
    expect(error.code).toBe("LAST_HR_ADMIN");
    expect((await sql(`SELECT status FROM staff WHERE user_id = $1`, [hana.userId])).rows[0].status).toBe("active");
  });
});
