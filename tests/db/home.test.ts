import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { loadOwnRequests, loadOwnTeam, pendingInvitations } from "../../features/home/queries";
import { submitLeave } from "../../features/leave/service";
import { inviteStaff, revokeInvite } from "../../features/staff/service";
import { seedUserId, setupAuthDatabase, state, viewerFor } from "./auth/helpers";

setupAuthDatabase("roster_home");

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const sql = (text: string, values: unknown[] = []) => state.database.client.query(text, values);

describe("the dashboard", () => {
  it("shows an employee their manager first, then who shares the manager", async () => {
    const { people, lead } = await loadOwnTeam(seedUserId("ben"));
    expect(lead).toBe(seedUserId("mia"));
    expect(people.map((person) => person.name)).toEqual(["Mia Okafor", "Ana Silva", "Dana Haile"]);
    expect(people[0]!.isManager).toBe(true);
  });

  it("shows a manager the people they lead, and leaves out who has left", async () => {
    const names = (await loadOwnTeam(seedUserId("mia"))).people.map((person) => person.name);
    expect(names).toEqual(expect.arrayContaining(["Ana Silva", "Ben Carter", "Dana Haile"]));
    await sql("UPDATE staff SET status = 'deactivated', deactivated_at = now() WHERE user_id = $1", [seedUserId("dana")]);
    expect((await loadOwnTeam(seedUserId("mia"))).people.map((person) => person.name)).not.toContain("Dana Haile");
    expect((await loadOwnTeam("nobody")).people).toEqual([]);
  });

  it("names who decides a waiting request and since when, and the newest answer", async () => {
    const id = seedUserId("ben");
    await submitLeave(viewerFor("ben", "employee", "Ben Carter"), { startDate: "2027-09-06", endDate: "2027-09-07", idempotencyKey: randomUUID() });
    const before = await loadOwnRequests(id);
    expect(before.waiting.length).toBeGreaterThan(0);
    expect(before.approver).toBe("Mia Okafor");
    expect(Number.isNaN(Date.parse(before.waiting[0]!.since))).toBe(false);

    const request = before.waiting[0]!.id;
    await sql("UPDATE leave_requests SET status = 'rejected', decided_by = $2, decided_at = now(), decision_note = 'No' WHERE id = $1", [request, seedUserId("mia")]);
    const after = await loadOwnRequests(id);
    expect(after.waiting.map((row) => row.id)).not.toContain(request);
    expect(after.decision).toMatchObject({ id: request, status: "rejected", by: "Mia Okafor" });
    await sql("UPDATE leave_requests SET decided_at = now() - interval '61 days' WHERE employee_id = $1 AND decided_at IS NOT NULL", [id]);
    expect((await loadOwnRequests(id)).decision).toBeNull();
  });

  it("lists open and run-out invitations for HR only, not cancelled ones", async () => {
    const invite = (name: string) => inviteStaff(hana, { name, email: `${name.toLowerCase()}@roster.test`, role: "employee" });
    const [first, second, third] = [await invite("Pia"), await invite("Quinn"), await invite("Rae")];
    await sql("UPDATE invitations SET created_at = now() - interval '9 days', expires_at = now() - interval '2 days' WHERE staff_id = $1", [second!.staffId]);
    await revokeInvite(hana, third!.staffId);
    const { rows, total } = await pendingInvitations(hana, 5);
    expect(rows.map((row) => [row.id, row.expired])).toEqual([[second!.staffId, true], [first!.staffId, false]]);
    expect(total).toBe(2);
    expect(await pendingInvitations(hana, 1)).toMatchObject({ total: 2 });
    expect(await pendingInvitations(mia, 5)).toEqual({ rows: [], total: 0 });

    // The one it replaced, made at the same moment, does not hide the new one.
    await sql(`INSERT INTO invitations (id, staff_id, token_hash, expires_at, created_at, revoked_at)
      SELECT '00000000-0000-4000-8000-000000000000', staff_id, 'replaced', expires_at, created_at, created_at FROM invitations WHERE staff_id = $1`, [first!.staffId]);
    expect((await pendingInvitations(hana, 5)).rows.map((row) => row.id)).toContain(first!.staffId);
  });
});
