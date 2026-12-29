import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setTestClock } from "../../../lib/clock";
import { setEmailSender } from "../../../lib/email";
import { FakeSender } from "../../../lib/email/fake-sender";
import { DomainError } from "../../../lib/errors";
import {
  createDepartment,
  deleteDepartment,
  setDepartmentArchived,
  inviteStaff,
  renameDepartment,
  updateStaff,
} from "../../../features/staff/service";
import { departmentChoices, departmentFilters } from "../../../features/staff/queries";
import { authRequest, SEED_PASSWORD, seedUserId, setupAuthDatabase, state, viewerFor } from "../auth/helpers";

setupAuthDatabase("roster_staff");

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const hugo = viewerFor("hugo", "hr_admin", "Hugo Brandt");
const mia = viewerFor("mia", "manager", "Mia Okafor");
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

type Person = { name: string; email: string; jobTitle: string | null; departmentId: string | null; managerId: string | null; role: "employee" | "manager" | "hr_admin"; version: number };

async function load(userId: string): Promise<Person & { userId: string }> {
  const row = (
    await sql(
      `SELECT u.name, u.email, u.role, s.job_title, s.department_id, s.manager_id, s.version
       FROM staff s JOIN "user" u ON u.id = s.user_id WHERE s.user_id = $1`,
      [userId],
    )
  ).rows[0];
  return { userId, name: row.name, email: row.email, role: row.role, jobTitle: row.job_title, departmentId: row.department_id, managerId: row.manager_id, version: row.version };
}

/** Saves `changes` on top of the person's current values, with their current version unless overridden. */
async function edit(actor: typeof hana, userId: string, changes: Partial<Person>) {
  const current = await load(userId);
  return updateStaff(actor, { ...current, ...changes });
}

const failure = async (promise: Promise<unknown>): Promise<DomainError> => {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    return error as DomainError;
  }
  throw new Error("expected a DomainError");
};

let counter = 0;
async function newPerson(role: "employee" | "manager" | "hr_admin", managerId?: string) {
  counter += 1;
  const created = await inviteStaff(hana, { name: `Test Person ${counter}`, email: `test.person${counter}@roster.test`, role, managerId });
  await sql(`UPDATE staff SET status = 'active' WHERE user_id = $1`, [created.staffId]);
  return created.staffId;
}

describe("saving with a version check", () => {
  it("applies the change, bumps the version and writes an audit row with only the changed fields", async () => {
    const before = await load(seedUserId("ana"));
    const result = await edit(hana, before.userId, { jobTitle: "Senior Analyst" });
    expect(result.version).toBe(before.version + 1);
    expect((await load(before.userId)).jobTitle).toBe("Senior Analyst");
    const audit = (await sql(`SELECT actor_id, before, after FROM audit_log WHERE action = 'staff.updated' AND entity_id = $1`, [before.userId])).rows[0];
    expect(audit.actor_id).toBe(hana.userId);
    expect(audit.before).toEqual({ jobTitle: before.jobTitle });
    expect(audit.after).toEqual({ jobTitle: "Senior Analyst" });
  });

  it("returns STALE with the current values when a second session saves an old version", async () => {
    const id = seedUserId("ben");
    const opened = await load(id);
    await updateStaff(hana, { ...opened, jobTitle: "First save" });
    const error = await failure(updateStaff(hugo, { ...opened, name: "Ben Renamed" }));
    expect(error.code).toBe("STALE");
    expect(error.details?.current).toMatchObject({ jobTitle: "First save", name: opened.name });
    // Nothing from the losing save was applied, and nothing from the winning one was lost.
    const after = await load(id);
    expect(after.name).toBe(opened.name);
    expect(after.jobTitle).toBe("First save");
  });

  it("does nothing, and writes no audit row, when nothing changed", async () => {
    const id = seedUserId("dana");
    const before = await load(id);
    const count = async () => Number((await sql(`SELECT count(*) FROM audit_log WHERE entity_id = $1`, [id])).rows[0].count);
    const audits = await count();
    const result = await updateStaff(hana, before);
    expect(result.version).toBe(before.version);
    expect(await count()).toBe(audits);
  });

  it("refuses anyone who is not HR", async () => {
    const error = await failure(edit(mia, seedUserId("ana"), { jobTitle: "Nope" }));
    expect(error.code).toBe("FORBIDDEN");
  });
});

describe("reporting lines", () => {
  it("refuses a loop between two people", async () => {
    const a = await newPerson("manager", hana.userId);
    const b = await newPerson("manager", a);
    const error = await failure(edit(hana, a, { managerId: b }));
    expect(error.code).toBe("MANAGER_LOOP");
    expect(error.message).toMatch(/^This would make Test Person \d+ manage someone who manages Test Person \d+\.$/);
  });

  it("refuses a loop through three people", async () => {
    const a = await newPerson("manager", hana.userId);
    const b = await newPerson("manager", a);
    const c = await newPerson("manager", b);
    expect((await failure(edit(hana, a, { managerId: c }))).code).toBe("MANAGER_LOOP");
  });

  it("refuses an employee as a manager", async () => {
    const error = await failure(edit(hana, seedUserId("ben"), { managerId: seedUserId("ana") }));
    expect(error.code).toBe("MANAGER_ROLE");
  });

  it("allows promoting someone and giving them a report in separate saves", async () => {
    const person = await newPerson("employee", mia.userId);
    await edit(hana, person, { role: "manager" });
    await edit(hana, seedUserId("omar"), { managerId: person });
    expect((await load(seedUserId("omar"))).managerId).toBe(person);
  });

  it("refuses demoting a manager who still has reports", async () => {
    const manager = await newPerson("manager", hana.userId);
    await newPerson("employee", manager);
    expect((await failure(edit(hana, manager, { role: "employee" }))).code).toBe("HAS_REPORTS");
  });
});

describe("changing an email", () => {
  it("revokes the open invite, issues a new one to the new address and ends old reset links", async () => {
    const created = await inviteStaff(hana, { name: "Email Mover", email: "mover.old@roster.test", role: "employee" });
    fake.reset();
    await sql(
      `INSERT INTO verification (id, identifier, value, expires_at) VALUES ('v1', 'reset-password:abc', $1, now() + interval '1 hour')`,
      [created.staffId],
    );
    await edit(hana, created.staffId, { email: "Mover.New@Roster.test" });

    const invitations = (await sql(`SELECT revoked_at, accepted_at FROM invitations WHERE staff_id = $1 ORDER BY created_at`, [created.staffId])).rows;
    expect(invitations).toHaveLength(2);
    expect(invitations[0].revoked_at).not.toBeNull();
    expect(invitations[1].revoked_at).toBeNull();
    expect((await sql(`SELECT 1 FROM verification WHERE value = $1`, [created.staffId])).rows).toHaveLength(0);
    expect((await load(created.staffId)).email).toBe("mover.new@roster.test");
    expect(fake.sent.map((sent) => sent.message.to)).toEqual(["mover.new@roster.test"]);
  });

  it("ends every session, and sign-in works with the new email only", async () => {
    const id = seedUserId("eli");
    const first = await authRequest("/sign-in/email", { body: { email: "eli@roster.test", password: SEED_PASSWORD } });
    expect(first.status).toBe(200);
    expect(Number((await sql(`SELECT count(*) FROM session WHERE user_id = $1`, [id])).rows[0].count)).toBeGreaterThan(0);

    await edit(hana, id, { email: "eli.new@roster.test" });
    expect(Number((await sql(`SELECT count(*) FROM session WHERE user_id = $1`, [id])).rows[0].count)).toBe(0);

    const old = await authRequest("/sign-in/email", { body: { email: "eli@roster.test", password: SEED_PASSWORD } });
    expect(old.status).not.toBe(200);
    const fresh = await authRequest("/sign-in/email", { body: { email: "eli.new@roster.test", password: SEED_PASSWORD } });
    expect(fresh.status).toBe(200);
  });

  it("refuses an address that is already taken", async () => {
    const error = await failure(edit(hana, seedUserId("ana"), { email: "ben@roster.test" }));
    expect(error.code).toBe("DUPLICATE");
  });
});

describe("departments", () => {
  it("creates, renames with a version check, and audits", async () => {
    const { id } = await createDepartment(hana, "  Legal ");
    const renamed = await renameDepartment(hana, { id, version: 1, name: "Legal & Risk" });
    expect(renamed.version).toBe(2);
    const stale = await failure(renameDepartment(hugo, { id, version: 1, name: "Other" }));
    expect(stale.code).toBe("STALE");
    expect(stale.details?.current).toMatchObject({ name: "Legal & Risk", version: 2 });
    const actions = (await sql(`SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY id`, [id])).rows.map((r) => r.action);
    expect(actions).toEqual(["department.created", "department.renamed"]);
  });

  it("refuses a duplicate name, whatever the case", async () => {
    await createDepartment(hana, "Sales Ops");
    expect((await failure(createDepartment(hana, "sales ops"))).code).toBe("DUPLICATE");
  });

  it("archives a department: people stay in it, nobody is added, and restoring opens it again", async () => {
    const { id } = await createDepartment(hana, "Old Office");
    await setDepartmentArchived(hana, { id, archived: true });
    await setDepartmentArchived(hana, { id, archived: true });
    expect((await departmentChoices()).some((item) => item.id === id)).toBe(false);
    expect((await departmentChoices(id)).find((item) => item.id === id)?.name).toBe("Old Office (archived)");
    // Nobody is in it, so there is nothing to filter by.
    expect((await departmentFilters()).some((item) => item.id === id)).toBe(false);

    const invite = { name: "Nora Late", email: "nora.late@roster.test", role: "employee" as const, departmentId: id };
    const refused = await failure(inviteStaff(hana, invite));
    expect([refused.code, Object.keys(refused.fieldErrors ?? {})]).toEqual(["INVALID", ["departmentId"]]);

    await setDepartmentArchived(hana, { id, archived: false });
    await inviteStaff(hana, invite);
    await setDepartmentArchived(hana, { id, archived: true });
    expect((await sql(`SELECT 1 FROM staff WHERE department_id = $1`, [id])).rows).toHaveLength(1);
    expect((await departmentFilters()).at(-1)).toEqual({ id, name: "Old Office (archived)" });
    const actions = (await sql(`SELECT action FROM audit_events WHERE entity_id = $1 ORDER BY id`, [id])).rows.map((row) => row.action);
    expect(actions).toEqual(["department.created", "department.archived", "department.restored", "department.archived"]);
  });

  it("deletes an empty department and refuses one that is in use", async () => {
    const { id } = await createDepartment(hana, "Temporary");
    await deleteDepartment(hana, id);
    expect((await sql(`SELECT 1 FROM departments WHERE id = $1`, [id])).rows).toHaveLength(0);

    const used = (await sql(`SELECT department_id AS id FROM staff WHERE department_id IS NOT NULL LIMIT 1`)).rows[0].id;
    expect((await failure(deleteDepartment(hana, used))).code).toBe("IN_USE");
  });
});

// Runs last: it changes who the HR admins are.
describe("the HR admin floor", () => {
  it("allows demoting one HR admin and refuses demoting the last active one", async () => {
    await edit(hana, hugo.userId, { role: "manager" });
    const error = await failure(edit(hana, hana.userId, { role: "manager" }));
    expect(error.code).toBe("LAST_HR_ADMIN");
    expect((await load(hana.userId)).role).toBe("hr_admin");
  });

  it("refuses a fallback approver who is not an active HR admin", async () => {
    await expect(sql(`UPDATE company_settings SET fallback_approver_id = $1`, [seedUserId("ana")])).rejects.toMatchObject({ code: "RS005" });
  });
});
