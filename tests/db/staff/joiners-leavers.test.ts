import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { partYear } from "../../../lib/allowance";
import { setTestClock } from "../../../lib/clock";
import type { IsoDate } from "../../../lib/dates/iso";
import { setEmailSender } from "../../../lib/email";
import { FakeSender } from "../../../lib/email/fake-sender";
import { approveLeave } from "../../../features/approvals/service";
import { listBalances, loadBalance } from "../../../features/balances/queries";
import { setEntitlement } from "../../../features/balances/service";
import { searchDirectory } from "../../../features/directory/queries";
import { loadOpenLeave } from "../../../features/leave/leaver";
import { queueReminders } from "../../../features/leave/reminders";
import { editLeave, submitLeave } from "../../../features/leave/service";
import { listBalanceReport } from "../../../features/reports/queries";
import { loadStaffMember } from "../../../features/staff/queries";
import { deactivateStaff, inviteStaff, removeInvited, resendInvite, revokeInvite, updateStaff } from "../../../features/staff/service";
import { setupAuthDatabase, state, viewerFor } from "../auth/helpers";

setupAuthDatabase("roster_joiners_leavers");

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const ana = viewerFor("ana", "employee", "Ana Silva");
const ben = viewerFor("ben", "employee", "Ben Carter");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sql = async (text: string, values: unknown[] = []) => (await state.database.client.query(text, values)).rows as Record<string, any>[];
const at = (iso: string) => setTestClock({ now: () => new Date(iso) });
const sender = new FakeSender();
const TODAY = "2027-02-01" as IsoDate;

beforeAll(() => setEmailSender(sender));
beforeEach(() => {
  sender.reset();
  at("2027-02-01T09:00:00.000Z");
});
afterAll(() => {
  setEmailSender(null);
  setTestClock(null);
});

const submit = (viewer: typeof ana, startDate: string, endDate: string) => submitLeave(viewer, { startDate, endDate, idempotencyKey: randomUUID() });
let next = 0;
const invite = (startDate?: string) => inviteStaff(hana, { name: `New Person ${++next}`, email: `new${next}@roster.test`, role: "employee", startDate });
const versionOf = async (id: string) => Number((await sql("SELECT version FROM staff WHERE user_id = $1", [id]))[0]!.version);

async function setStart(id: string, startDate: string | null) {
  const [row] = await sql(`SELECT u.name, u.email, u.role, s.job_title, s.department_id, s.manager_id, s.version FROM staff s JOIN "user" u ON u.id = s.user_id WHERE s.user_id = $1`, [id]);
  return updateStaff(hana, { userId: id, version: row!.version, name: row!.name, email: row!.email, role: row!.role, jobTitle: row!.job_title, departmentId: row!.department_id, managerId: row!.manager_id, startDate });
}

describe("start dates", () => {
  it("has the same part-year rule in the database and in the code", async () => {
    for (const days of [20, 25, 22.5]) {
      for (const start of [null, "2026-05-01", "2028-01-01", ...Array.from({ length: 12 }, (_, month) => `2027-${String(month + 1).padStart(2, "0")}-15`)]) {
        const [row] = await sql("SELECT part_year_allowance($1, 2027, $2::date) AS days", [days, start]);
        expect(Number(row!.days), `${days} ${start}`).toBe(partYear(days, 2027, start));
      }
    }
  });

  it("gives a July joiner half the allowance everywhere it is shown, and all of it the year after", async () => {
    const { staffId } = await invite("2027-07-05");
    const [{ days }] = (await sql("SELECT default_annual_allowance AS days FROM company_settings")) as [{ days: number }];
    expect((await loadBalance(staffId, 2027, TODAY))!.available).toBe(days / 2);
    expect((await loadBalance(staffId, 2028, TODAY))!.available).toBe(days);
    const listed = await listBalances(hana, { year: 2027, q: `new${next}@`, page: 1 });
    expect(listed.rows[0]).toMatchObject({ staffId, allowance: days / 2, available: days / 2 });
    expect((await listBalanceReport(hana, 2027, TODAY, [staffId]))[0]).toMatchObject({ allowance: days / 2, available: days / 2 });
  });

  it("changes a usual allowance with the date, and keeps one HR set by hand", async () => {
    const { staffId } = await invite();
    const usual = (await loadBalance(staffId, 2027, TODAY))!.allowance;
    await sql("INSERT INTO leave_entitlements (staff_id, year, annual_allowance, opening_balance) VALUES ($1, 2027, $2, 0)", [staffId, usual]);
    await setStart(staffId, "2027-07-01");
    const half = (await loadBalance(staffId, 2027, TODAY))!;
    expect(half.allowance).toBe(usual / 2);
    await setEntitlement(hana, { staffId, year: 2027, version: half.version!, annualAllowance: 13, openingBalance: 0 });
    await setStart(staffId, "2027-10-01");
    expect((await loadBalance(staffId, 2027, TODAY))!.allowance).toBe(13);
  });

  it("refuses leave before the first day, and a first day after leave that is planned", async () => {
    await setStart(ben.userId, "2027-03-01");
    await expect(submit(ben, "2027-02-22", "2027-02-23")).rejects.toMatchObject({ code: "INVALID_DATES", fieldErrors: { startDate: [expect.stringContaining("1 Mar 2027")] } });
    await submit(ben, "2027-03-04", "2027-03-04");
    await expect(setStart(ben.userId, "2027-04-01")).rejects.toMatchObject({ code: "INVALID", fieldErrors: { startDate: [expect.stringContaining("4 Mar 2027")] } });
    await setStart(ben.userId, null);
  });
});

describe("reminders", () => {
  const reminders = () => sender.sent.filter((mail) => mail.message.subject.startsWith("Reminder:"));
  const drain = async () => (await import("../../../lib/email/outbox")).drainOutbox();

  it("reminds whoever decides after three days, then every seven, once each", async () => {
    // Requests from the sample data have waited for ages: settle them first.
    await queueReminders(10_000);
    await drain();
    sender.reset();
    const request = await submit(ana, "2027-09-06", "2027-09-07");
    const mine = async () => {
      await queueReminders(10_000);
      return Number((await sql("SELECT count(*) AS n FROM email_outbox WHERE kind = 'request_reminder' AND idempotency_key LIKE $1", [`reminder:${request.id}:%`]))[0]!.n);
    };
    at("2027-02-04T08:59:00.000Z");
    expect(await mine()).toBe(0);
    at("2027-02-04T09:01:00.000Z");
    expect(await mine()).toBe(1);
    expect(await mine()).toBe(1);
    await drain();
    const mail = reminders().find((item) => item.message.to === "mia@roster.test" && item.message.subject.includes("Ana Silva"))!;
    expect(mail.message.subject).toBe("Reminder: leave request from Ana Silva");
    at("2027-02-11T08:59:00.000Z");
    expect(await mine()).toBe(1);
    at("2027-02-11T09:01:00.000Z");
    expect(await mine()).toBe(2);
    // A long pause brings one reminder, not all that were missed.
    at("2027-03-20T09:00:00.000Z");
    expect(await mine()).toBe(3);
    // A changed request starts to wait again.
    const edited = await editLeave(ana, { requestId: request.id, version: request.version, startDate: "2027-09-06", endDate: "2027-09-08" });
    expect(await mine()).toBe(3);
    await approveLeave(mia, { requestId: request.id, version: edited.version });
    at("2027-04-20T09:00:00.000Z");
    expect(await mine()).toBe(3);
  });
});

describe("invitations that no longer work", () => {
  const stateOf = async (id: string) => (await loadStaffMember(id))!.invitation;

  it("says open, expired or cancelled, and open again after a new one", async () => {
    const { staffId } = await invite();
    expect(await stateOf(staffId)).toBe("open");
    at("2027-02-08T09:00:01.000Z");
    expect(await stateOf(staffId)).toBe("expired");
    await resendInvite(hana, staffId);
    expect(await stateOf(staffId)).toBe("open");
    at("2027-02-08T10:00:00.000Z");
    await revokeInvite(hana, staffId);
    expect(await stateOf(staffId)).toBe("cancelled");
    const list = { q: `new${next}@`, sort: { key: "name", dir: "asc" }, page: 1 } as const;
    expect((await searchDirectory(hana, list)).rows[0]).toMatchObject({ status: "invited", invitation: "cancelled" });
    expect((await searchDirectory(mia, list)).rows).toEqual([]);
    expect(await stateOf(ana.userId)).toBeNull();
  });

  it("removes someone who never joined and keeps the history of it", async () => {
    const { staffId } = await invite("2027-07-01");
    await expect(removeInvited(hana, { userId: staffId, version: 99 })).rejects.toMatchObject({ code: "STALE" });
    await expect(removeInvited(mia, { userId: staffId, version: await versionOf(staffId) })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await removeInvited(hana, { userId: staffId, version: await versionOf(staffId) });
    expect(await sql('SELECT id FROM "user" WHERE id = $1', [staffId])).toEqual([]);
    expect((await sql("SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY id", [staffId])).map((row) => row.action)).toEqual(["staff.invited", "staff.removed"]);
    // The address is free again.
    await inviteStaff(hana, { name: "Again", email: `new${next}@roster.test`, role: "employee" });
  });

  it("does not remove someone who joined, or whom people report to", async () => {
    await expect(removeInvited(hana, { userId: ana.userId, version: await versionOf(ana.userId) })).rejects.toMatchObject({ code: "INVALID" });
    const lead = await inviteStaff(hana, { name: "New Lead", email: "lead@roster.test", role: "manager" });
    const { staffId } = await invite();
    await sql("UPDATE staff SET manager_id = $1 WHERE user_id = $2", [lead.staffId, staffId]);
    await expect(removeInvited(hana, { userId: lead.staffId, version: await versionOf(lead.staffId) })).rejects.toMatchObject({ code: "INVALID" });
  });
});

describe("leavers", () => {
  it("closes waiting and planned leave, keeps leave that began, and tells the manager", async () => {
    const who = viewerFor("dana", "employee", "Dana Haile");
    await sql("UPDATE leave_requests SET status = 'withdrawn' WHERE employee_id = $1 AND status IN ('pending', 'approved')", [who.userId]);
    const { manager_id } = (await sql("SELECT manager_id FROM staff WHERE user_id = $1", [who.userId]))[0]!;
    const [boss] = await sql(`SELECT u.id, u.name, u.email, u.role FROM "user" u WHERE u.id = $1`, [manager_id]);
    const manager = { ...mia, userId: boss!.id, name: boss!.name, role: boss!.role };
    const running = await submit(who, "2027-02-01", "2027-02-03");
    await approveLeave(manager, { requestId: running.id, version: running.version });
    const planned = await submit(who, "2027-05-03", "2027-05-04");
    await approveLeave(manager, { requestId: planned.id, version: planned.version });
    const waiting = await submit(who, "2027-06-07", "2027-06-08");
    expect((await loadOpenLeave(who.userId)).map((row) => [row.id, row.started])).toEqual([[running.id, true], [planned.id, false], [waiting.id, false]]);
    sender.reset();

    const result = await deactivateStaff(hana, { userId: who.userId, version: await versionOf(who.userId), reason: "Left the company", reassign: [] });

    expect(result.closedLeave).toBe(2);
    const states = Object.fromEntries((await sql("SELECT id, status FROM leave_requests WHERE id = ANY($1)", [[running.id, planned.id, waiting.id]])).map((row) => [row.id, row.status]));
    expect(states).toEqual({ [running.id]: "approved", [planned.id]: "cancelled", [waiting.id]: "withdrawn" });
    expect(sender.sent.map((mail) => mail.message.to)).toEqual([boss!.email]);
    expect(Number((await sql("SELECT pending FROM v_balance_summary WHERE staff_id = $1 AND year = 2027", [who.userId]))[0]!.pending)).toBe(0);
    expect(await sql("SELECT note FROM leave_request_events WHERE request_id = $1 AND to_status = 'cancelled'", [planned.id])).toHaveLength(1);
  });
});

