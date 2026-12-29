import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setTestClock } from "../../../lib/clock";
import { setEmailSender } from "../../../lib/email";
import { FakeSender } from "../../../lib/email/fake-sender";
import type { IsoDate } from "../../../lib/dates/iso";
import { approvalCount, approvalQueue, teamOverview } from "../../../features/approvals/queries";
import { listMyLeave, loadLeaveDetail, loadLeaveSummary, recentLeave, teamAbsences } from "../../../features/leave/queries";
import { submitLeave } from "../../../features/leave/service";
import { seedCompany, seedUserId } from "../../../scripts/seed-synthetic";
import { generateCompany } from "../../fixtures/company";
import { setupAuthDatabase, state, viewerFor } from "../auth/helpers";

setupAuthDatabase("roster_leave_queries", { seed: false });

const TODAY = "2027-02-01" as IsoDate;
const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const ana = viewerFor("ana", "employee", "Ana Silva");
const eli = viewerFor("eli", "employee", "Eli Cohen");
const omar = viewerFor("omar", "employee", "Omar Farouk");
const id = seedUserId;

beforeAll(async () => {
  setEmailSender(new FakeSender());
  await seedCompany(state.database.client, generateCompany(), "acceptance");
  setTestClock({ now: () => new Date("2027-02-01T09:00:00.000Z") });
}, 300_000);
afterAll(() => {
  setTestClock(null);
  setEmailSender(null);
});

describe("my leave", () => {
  it("splits Ana's year into the tabs", async () => {
    const all = await listMyLeave(id("ana"), { tab: "all", year: 2027, today: TODAY });
    expect(all.map((row) => row.startDate)).toContain("2027-03-01");
    expect((await listMyLeave(id("ana"), { tab: "approved", year: 2027, today: TODAY })).map((row) => row.startDate)).toContain("2027-03-01");
    expect(await listMyLeave(id("ana"), { tab: "pending", year: 2027, today: TODAY })).toEqual([]);
    const later = "2027-04-01" as IsoDate;
    expect((await listMyLeave(id("ana"), { tab: "past", year: 2027, today: later })).map((row) => row.startDate)).toContain("2027-03-01");
    const dana = await listMyLeave(id("dana"), { tab: "closed", year: 2027, today: TODAY });
    expect(dana.map((row) => row.status).sort()).toEqual(["cancelled", "withdrawn"]);
  });

  it("summarises the next leave and what is pending, with who decides", async () => {
    const summary = await loadLeaveSummary(id("ben"), TODAY);
    expect(summary.next?.startDate).toBe("2027-04-12");
    expect(summary.pending.map((row) => [row.startDate, row.approver])).toEqual([["2027-06-07", "Your manager"]]);
    expect((await loadLeaveSummary(id("eli"), TODAY)).next?.startDate).toBe("2027-10-04");
    expect(await recentLeave(id("dana"), 1)).toHaveLength(1);
  });
});

describe("request detail", () => {
  it("shows a request to its owner, their manager and HR, and hides it from anyone else", async () => {
    const [request] = await listMyLeave(id("ana"), { tab: "approved", year: 2027, today: TODAY });
    for (const viewer of [ana, mia, hana]) {
      const detail = await loadLeaveDetail(viewer, request!.id);
      expect(detail?.employeeName).toBe("Ana Silva");
      expect(detail?.events.map((event) => event.to)).toEqual(["pending", "approved"]);
      expect(detail?.events[1]?.actorName).toBe("Mia Okafor");
    }
    expect(await loadLeaveDetail(omar, request!.id)).toBeNull();
    expect(await loadLeaveDetail(ana, "not-a-uuid")).toBeNull();
    expect(await loadLeaveDetail(ana, randomUUID())).toBeNull();
  });

  it("names who will decide a pending request", async () => {
    const [pending] = await listMyLeave(id("ben"), { tab: "pending", year: 2027, today: TODAY });
    expect((await loadLeaveDetail(mia, pending!.id))?.approver).toEqual({ kind: "manager", name: "Mia Okafor" });
  });
});

describe("approvals", () => {
  it("shows a manager their reports' requests, with the balance after approval", async () => {
    const queue = await approvalQueue(mia, { page: 1 });
    const ben = queue.rows.find((row) => row.employeeName === "Ben Carter");
    expect(ben).toMatchObject({ startDate: "2027-06-07", workingDays: 5, availableAfter: 11, revision: 1 });
    expect(queue.rows.every((row) => ["Ana Silva", "Ben Carter", "Dana Haile"].includes(row.employeeName))).toBe(true);
    expect(await approvalCount(mia)).toBe(queue.total);
  });

  it("shows HR the requests with no active manager, and everything with scope all", async () => {
    const request = await submitLeave(eli, { startDate: "2027-11-01", endDate: "2027-11-01", idempotencyKey: randomUUID() });
    const mine = await approvalQueue(hana, { scope: "mine" });
    expect(mine.rows.find((row) => row.id === request.id)).toMatchObject({ employeeName: "Eli Cohen", availableAfter: 15 });
    expect(mine.rows.some((row) => row.employeeName === "Ben Carter")).toBe(false);
    const all = await approvalQueue(hana, { scope: "all" });
    const pages = Math.ceil(all.total / all.pageSize);
    const names = new Set<string>();
    for (let page = 1; page <= pages; page += 1) (await approvalQueue(hana, { scope: "all", page })).rows.forEach((row) => names.add(row.employeeName));
    expect(names.has("Ben Carter")).toBe(true);
    expect(all.total).toBeGreaterThan(mine.total);
    expect(await approvalCount(hana, "all")).toBe(all.total);
    expect(await approvalCount(ana)).toBe(0);
  });

  it("lists a manager's team with balances and next leave", async () => {
    const team = await teamOverview(mia, 2027, TODAY);
    expect(team.map((row) => [row.name, row.available, row.pending])).toEqual([["Ana Silva", 18, 0], ["Ben Carter", 11, 5], ["Dana Haile", 20, 0]]);
    expect(team[0]?.nextLeave).toEqual({ startDate: "2027-03-01", endDate: "2027-03-05" });
    expect(await teamOverview(ana, 2027, TODAY)).toEqual([]);
  });

  it("shows teammates who are away, by name and dates only", async () => {
    const away = await teamAbsences(id("ben"), "2027-03-01" as IsoDate, "2027-03-07" as IsoDate);
    expect(away).toEqual([{ employeeId: id("ana"), name: "Ana Silva", startDate: "2027-03-01", endDate: "2027-03-05", startsAtNoon: false, endsAtNoon: false }]);
    expect(await teamAbsences(id("omar"), "2027-03-01" as IsoDate, "2027-03-07" as IsoDate)).toEqual([]);
  });
});
