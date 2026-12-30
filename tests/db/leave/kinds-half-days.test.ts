import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setTestClock } from "../../../lib/clock";
import { setEmailSender } from "../../../lib/email";
import { FakeSender } from "../../../lib/email/fake-sender";
import type { IsoDate } from "../../../lib/dates/iso";
import { LEAVE_KINDS, usesAllowance } from "../../../lib/leave-kinds";
import { approvalQueue } from "../../../features/approvals/queries";
import { approveLeave } from "../../../features/approvals/service";
import { loadBalance } from "../../../features/balances/queries";
import { timeline } from "../../../features/calendar/queries";
import { loadLeaveDetail, teamAbsences } from "../../../features/leave/queries";
import { editLeave, previewLeave, recordLeaveForEmployee, submitLeave } from "../../../features/leave/service";
import { buildReport } from "../../../features/reports/export";
import { updateStaff } from "../../../features/staff/service";
import { seedUserId, setupAuthDatabase, state, viewerFor } from "../auth/helpers";

setupAuthDatabase("roster_leave_kinds");

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const ana = viewerFor("ana", "employee", "Ana Silva");
const ben = viewerFor("ben", "employee", "Ben Carter");
const dana = viewerFor("dana", "employee", "Dana Haile");
const omar = viewerFor("omar", "employee", "Omar Farouk");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sql = async (text: string, values: unknown[] = []) => (await state.database.client.query(text, values)).rows as Record<string, any>[];
const balance = async (who: typeof ana) => (await sql("SELECT used, pending, available FROM v_balance_summary WHERE staff_id = $1 AND year = 2027", [who.userId]))[0]!;

const sender = new FakeSender();
beforeAll(() => setEmailSender(sender));
beforeEach(() => {
  sender.reset();
  setTestClock({ now: () => new Date("2027-02-01T09:00:00.000Z") });
});
afterAll(() => {
  setEmailSender(null);
  setTestClock(null);
});

type Extra = Partial<Omit<Parameters<typeof submitLeave>[1], "startDate" | "endDate">>;
const submit = (viewer: typeof ana, startDate: string, endDate: string, extra: Extra = {}) => submitLeave(viewer, { startDate, endDate, idempotencyKey: randomUUID(), ...extra });

async function setWeekdays(who: typeof ana, workingWeekdays: string) {
  const [row] = await sql(`SELECT u.name, u.email, u.role, s.job_title, s.department_id, s.manager_id, s.version FROM staff s JOIN "user" u ON u.id = s.user_id WHERE s.user_id = $1`, [who.userId]);
  return updateStaff(hana, { userId: who.userId, version: row!.version, name: row!.name, email: row!.email, role: row!.role, jobTitle: row!.job_title, departmentId: row!.department_id, managerId: row!.manager_id, workingWeekdays });
}

describe("kinds of leave", () => {
  it("has the same rule in the database and in the code", async () => {
    const rows = await sql("SELECT kind::text, uses_allowance(kind) AS uses FROM unnest(enum_range(NULL::leave_kind)) AS kind");
    expect(rows).toEqual(LEAVE_KINDS.map((kind) => ({ kind, uses: usesAllowance(kind) })));
  });

  it("leaves the balance alone for sick, unpaid and parental leave, however long", async () => {
    const before = await balance(ana);
    for (const [kind, start, end] of [["sick", "2027-06-01", "2027-07-30"], ["unpaid", "2027-08-02", "2027-08-06"], ["parental", "2027-09-01", "2027-11-30"]] as const) {
      const request = await submit(ana, start, end, { kind });
      expect(await balance(ana)).toEqual(before);
      await approveLeave(mia, { requestId: request.id, version: request.version });
      expect(await balance(ana)).toEqual(before);
    }
    const view = (await loadBalance(ana.userId, 2027, "2027-02-01" as IsoDate))!;
    expect(view.otherKinds.map((item) => item.kind)).toEqual(["sick", "unpaid", "parental"]);
    expect(view.usedTaken + view.usedUpcoming).toBe(view.used);
  });

  it("checks the allowance when an edit turns sick leave into annual leave", async () => {
    const request = await submit(ben, "2027-06-01", "2027-07-30", { kind: "sick" });
    await expect(editLeave(ben, { requestId: request.id, version: request.version, startDate: "2027-06-01", endDate: "2027-07-30", kind: "annual" })).rejects.toMatchObject({ code: "INSUFFICIENT_BALANCE" });
    const edited = await editLeave(ben, { requestId: request.id, version: request.version, startDate: "2027-06-01", endDate: "2027-06-02" });
    expect((await sql("SELECT kind FROM leave_requests WHERE id = $1", [request.id]))[0]!.kind).toBe("sick");
    const { available } = await balance(ben);
    await editLeave(ben, { requestId: request.id, version: edited.version, startDate: "2027-06-01", endDate: "2027-06-02", kind: "annual" });
    expect((await balance(ben)).available).toBe(available - 2);
    expect(await sql("SELECT kind FROM leave_request_events WHERE request_id = $1 ORDER BY revision", [request.id])).toEqual([{ kind: "sick" }, { kind: "sick" }, { kind: "annual" }]);
  });

  it("tells the approver the kind, and colleagues never", async () => {
    const request = await submit(dana, "2027-03-15", "2027-03-16", { kind: "sick" });
    const queued = (await approvalQueue(mia, {})).rows.find((row) => row.id === request.id)!;
    expect(queued).toMatchObject({ kind: "sick", availableAfter: null });
    await approveLeave(mia, { requestId: request.id, version: request.version });
    expect(await loadLeaveDetail(ben, request.id)).toBeNull();
    const away = await teamAbsences(ben.userId, "2027-03-15" as IsoDate, "2027-03-16" as IsoDate);
    const seen = await timeline(ben, { days: ["2027-03-15" as IsoDate, "2027-03-16" as IsoDate] });
    expect(away.map((row) => row.name)).toContain("Dana Haile");
    expect(seen.people.find((person) => person.id === dana.userId)!.absences).toHaveLength(1);
    for (const shown of [away, seen, sender.sent.map(({ message }) => [message.subject, message.html, message.text])]) expect(JSON.stringify(shown).toLowerCase()).not.toMatch(/sick|"kind"/);
  });

  it("writes the kind into the files of HR and of the person's own manager", async () => {
    const file = JSON.stringify(await buildReport(hana, "requests", (key) => (key === "kind" ? ["sick"] : []), "2027-02-01" as IsoDate));
    expect(file).toContain("Sick leave");
    expect(file).not.toContain("Parental leave");
  });
});

describe("half days", () => {
  it("lets a morning and an afternoon share a day, and nothing overlap", async () => {
    const morning = await submit(omar, "2027-04-05", "2027-04-05", { endsAtNoon: true });
    expect(morning.workingDays).toBe(0.5);
    await expect(submit(omar, "2027-04-05", "2027-04-05", { endsAtNoon: true })).rejects.toMatchObject({ code: "OVERLAP" });
    await expect(submit(omar, "2027-04-05", "2027-04-06")).rejects.toMatchObject({ code: "OVERLAP" });
    expect(await previewLeave(omar, { startDate: "2027-04-05", endDate: "2027-04-05", endsAtNoon: true })).toMatchObject({ ok: false, code: "OVERLAP" });
    const { available } = await balance(omar);
    expect((await submit(omar, "2027-04-05", "2027-04-06", { startsAtNoon: true })).workingDays).toBe(1.5);
    expect((await balance(omar)).available).toBe(available - 1.5);
  });

  it("refuses a day that starts and ends at midday", async () => {
    await expect(submit(omar, "2027-04-08", "2027-04-08", { startsAtNoon: true, endsAtNoon: true })).rejects.toMatchObject({ code: "INVALID_DATES" });
  });
});

describe("working days of one person", () => {
  it("takes nothing from the holiday balance for a part-timer's half sick day", async () => {
    await setWeekdays(omar, "123");
    const before = await balance(omar);
    const request = await recordLeaveForEmployee(hana, { employeeId: omar.userId, kind: "sick", startDate: "2027-05-03", endDate: "2027-05-03", endsAtNoon: true });
    expect(request.workingDays).toBe(0.5);
    expect(await balance(omar)).toEqual(before);
  });

  it("counts only the days they work, and refuses leave on a day off", async () => {
    expect((await submit(omar, "2027-05-10", "2027-05-16")).workingDays).toBe(3);
    await expect(submit(omar, "2027-05-20", "2027-05-21")).rejects.toMatchObject({ code: "NO_WORKING_DAYS" });
  });

  it("recounts open leave when the days change, and leaves past leave alone", async () => {
    const past = await recordLeaveForEmployee(hana, { employeeId: dana.userId, startDate: "2027-01-18", endDate: "2027-01-22" });
    const open = await submit(dana, "2027-06-07", "2027-06-11");
    const gone = await submit(dana, "2027-06-18", "2027-06-18");
    sender.reset();
    await setWeekdays(dana, "1234");
    const days = async (id: string) => (await sql("SELECT working_days, status FROM leave_requests WHERE id = $1", [id]))[0];
    expect(await days(past.id)).toEqual({ working_days: 5, status: "approved" });
    expect(await days(open.id)).toEqual({ working_days: 4, status: "pending" });
    expect(await days(gone.id)).toMatchObject({ status: "withdrawn" });
    expect(sender.sent.map(({ message }) => message.kind).sort()).toEqual(["leave_auto_withdrawn", "leave_auto_withdrawn", "request_changed"]);
  });

  it("refuses an empty week", async () => {
    await expect(setWeekdays(ben, "")).rejects.toMatchObject({ code: "INVALID" });
    await expect(sql("UPDATE staff SET working_weekdays = '21' WHERE user_id = $1", [seedUserId("ben")])).rejects.toMatchObject({ code: "23514" });
  });
});
