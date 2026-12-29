import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setTestClock } from "../../../lib/clock";
import { setEmailSender } from "../../../lib/email";
import { FakeSender } from "../../../lib/email/fake-sender";
import { DomainError } from "../../../lib/errors";
import type { Viewer } from "../../../lib/authz/viewer";
import { approvalQueue } from "../../../features/approvals/queries";
import { approveLeave, rejectLeave } from "../../../features/approvals/service";
import { previewLeave, recordLeaveForEmployee, submitLeave } from "../../../features/leave/service";
import { seedUserId, setupAuthDatabase, state, viewerFor } from "../auth/helpers";

setupAuthDatabase("roster_who_approves");

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const hugo = viewerFor("hugo", "hr_admin", "Hugo Brandt");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const oscar = viewerFor("oscar", "manager", "Oscar Larsen");
const ana = viewerFor("ana", "employee", "Ana Silva");
const query = async (text: string, values: unknown[] = []) => (await state.database.client.query(text, values)).rows;
const setManager = (key: string, manager: string | null) => query("UPDATE staff SET manager_id = $2 WHERE user_id = $1", [seedUserId(key), manager && seedUserId(manager)]);
const submit = (viewer: Viewer, day: string) => submitLeave(viewer, { startDate: day, endDate: day, idempotencyKey: randomUUID() });
/** Who was emailed about a new request. */
const told = async (id: string) => (await query("SELECT to_email FROM email_outbox WHERE idempotency_key LIKE '%' || $1 || '%' ORDER BY to_email", [id])).map((row) => row.to_email);
const waitsFor = async (viewer: Viewer, id: string) => JSON.stringify(await approvalQueue(viewer)).includes(id);
const codeOf = (promise: Promise<unknown>) => promise.then(() => "ok", (error: unknown) => (error instanceof DomainError ? error.code : String(error)));

beforeAll(async () => {
  setEmailSender(new FakeSender());
  // In the sample data they report to Hana, so she could not report to them.
  await setManager("mia", null);
  await setManager("hugo", null);
});
beforeEach(() => setTestClock({ now: () => new Date("2027-02-01T09:00:00.000Z") }));
afterAll(() => {
  setEmailSender(null);
  setTestClock(null);
});

describe("an HR admin's leave", () => {
  it.each([
    ["a manager", "mia", mia, "2027-09-06"],
    ["another HR admin", "hugo", hugo, "2027-09-07"],
  ] as const)("goes to their manager, %s, who can approve it", async (_label, key, manager, day) => {
    await setManager("hana", key);
    const request = await submit(hana, day);
    expect(await told(request.id)).toEqual([`${key}@roster.test`]);
    expect(await waitsFor(manager, request.id)).toBe(true);
    expect((await approveLeave(manager, { requestId: request.id, version: request.version })).status).toBe("approved");
  });

  it("is never decided or recorded by themselves, with or without a manager", async () => {
    for (const [manager, day] of [["mia", "2027-09-13"], [null, "2027-09-14"]] as const) {
      await setManager("hana", manager);
      const request = await submit(hana, day);
      expect(await waitsFor(hana, request.id)).toBe(false);
      expect(await codeOf(approveLeave(hana, { requestId: request.id, version: request.version }))).toBe("NOT_FOUND");
      expect(await codeOf(rejectLeave(hana, { requestId: request.id, version: request.version, note: "Not me" }))).toBe("NOT_FOUND");
    }
    const own = { employeeId: hana.userId, startDate: "2027-09-20", endDate: "2027-09-20", idempotencyKey: randomUUID() };
    expect(await codeOf(recordLeaveForEmployee(hana, own))).toBe("FORBIDDEN");
    expect((await query("SELECT status FROM leave_requests WHERE employee_id = $1 AND start_date IN ('2027-09-13', '2027-09-14')", [hana.userId])).map((row) => row.status)).toEqual(["pending", "pending"]);
  });

  it("waits for a manager when nobody else can approve, and choosing one is enough", async () => {
    await setManager("hana", null);
    await query("UPDATE staff SET status = 'deactivated' WHERE user_id = $1", [hugo.userId]);
    try {
      expect(await previewLeave(hana, { startDate: "2027-10-04", endDate: "2027-10-04" })).toMatchObject({ ok: false, code: "NO_APPROVER", message: expect.stringContaining("choose a manager") });
      await setManager("hana", "mia");
      expect((await submit(hana, "2027-10-04")).status).toBe("pending");
    } finally {
      await query("UPDATE staff SET status = 'active' WHERE user_id = $1", [hugo.userId]);
    }
  });
});

it("hands open requests to the new manager when the manager changes", async () => {
  const request = await submit(ana, "2027-09-28");
  expect([await waitsFor(mia, request.id), await waitsFor(oscar, request.id)]).toEqual([true, false]);
  await setManager("ana", "oscar");
  expect([await waitsFor(mia, request.id), await waitsFor(oscar, request.id)]).toEqual([false, true]);
  expect(await codeOf(approveLeave(mia, { requestId: request.id, version: request.version }))).toBe("NOT_FOUND");
  expect((await approveLeave(oscar, { requestId: request.id, version: request.version })).status).toBe("approved");
});
