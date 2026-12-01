import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setTestClock } from "../../../lib/clock";
import { setEmailSender } from "../../../lib/email";
import { FakeSender } from "../../../lib/email/fake-sender";
import { monthAbsences } from "../../../features/calendar/queries";
import { monthDays, shiftMonth } from "../../../features/calendar/month";
import { seedCompany, seedUserId } from "../../../scripts/seed-synthetic";
import { generateCompany } from "../../fixtures/company";
import { setupAuthDatabase, state, viewerFor } from "../auth/helpers";

setupAuthDatabase("roster_calendar", { seed: false });

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const ana = viewerFor("ana", "employee", "Ana Silva");
const omar = viewerFor("omar", "employee", "Omar Farouk");
const id = seedUserId;
const names = (view: Awaited<ReturnType<typeof monthAbsences>>) => view.people.map((person) => person.name).sort();

beforeAll(async () => {
  setEmailSender(new FakeSender());
  await seedCompany(state.database.client, generateCompany(), "acceptance");
  setTestClock({ now: () => new Date("2027-02-01T09:00:00.000Z") });
  // Reasons that must never reach the calendar.
  await state.database.client.query("UPDATE leave_requests SET note = 'SECRET-NOTE-123', decision_note = 'SECRET-NOTE-123' WHERE employee_id = $1", [id("ana")]);
}, 300_000);
afterAll(() => {
  setTestClock(null);
  setEmailSender(null);
});

describe("month helpers", () => {
  it("lists the days of a month, including a leap February", () => {
    expect(monthDays("2027-03")).toHaveLength(31);
    expect(monthDays("2028-02")).toHaveLength(29);
    expect(monthDays("2027-02")[0]).toBe("2027-02-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(shiftMonth("2027-12", 1)).toBe("2028-01");
  });
});

describe("who sees whom", () => {
  it("shows Ana her team and nobody else's", async () => {
    const view = await monthAbsences(ana, { month: "2027-03" });
    expect(names(view)).toEqual(["Ana Silva", "Ben Carter", "Dana Haile", "Mia Okafor"]);
    expect(names(view)).not.toContain("Omar Farouk");
    expect(view.people.find((person) => person.name === "Ana Silva")!.absences).toEqual([{ start: "2027-03-01", end: "2027-03-05" }]);
  });

  it("shows Mia her reports and Omar his own team", async () => {
    const view = await monthAbsences(mia, { month: "2027-03" });
    for (const name of ["Ana Silva", "Ben Carter", "Dana Haile", "Mia Okafor"]) expect(names(view)).toContain(name);
    expect(names(await monthAbsences(omar, { month: "2027-03" }))).toContain("Omar Farouk");
    expect(names(await monthAbsences(omar, { month: "2027-03" }))).not.toContain("Ana Silva");
  });

  it("shows HR everyone, and one department when asked", async () => {
    const everyone = await monthAbsences(hana, { month: "2027-03" });
    const active = await state.database.client.query<{ n: string }>("SELECT count(*) n FROM staff WHERE status = 'active'");
    expect(everyone.people).toHaveLength(Number(active.rows[0]!.n));
    const dept = await state.database.client.query<{ id: string; name: string }>(
      "SELECT d.id, d.name FROM staff s JOIN departments d ON d.id = s.department_id WHERE s.user_id = $1",
      [id("ana")],
    );
    const filtered = await monthAbsences(hana, { month: "2027-03", departmentId: dept.rows[0]!.id });
    expect(filtered.people.length).toBeGreaterThan(0);
    expect(filtered.people.length).toBeLessThan(everyone.people.length);
    expect(new Set(filtered.people.map((person) => person.department))).toEqual(new Set([dept.rows[0]!.name]));
  });

  it("ignores a department filter from someone who is not HR", async () => {
    const other = await state.database.client.query<{ id: string }>("SELECT id FROM departments LIMIT 1");
    const view = await monthAbsences(ana, { month: "2027-03", departmentId: other.rows[0]!.id });
    expect(names(view)).toEqual(["Ana Silva", "Ben Carter", "Dana Haile", "Mia Okafor"]);
  });
});

describe("what appears", () => {
  it("shows approved leave only, not pending, withdrawn or cancelled", async () => {
    const june = await monthAbsences(mia, { month: "2027-06" });
    expect(june.people.find((person) => person.name === "Ben Carter")!.absences).toEqual([]); // pending 7-11 June
    const july = await monthAbsences(mia, { month: "2027-07" });
    expect(july.people.find((person) => person.name === "Dana Haile")!.absences).toEqual([]); // cancelled
    const april = await monthAbsences(mia, { month: "2027-04" });
    expect(april.people.find((person) => person.name === "Ben Carter")!.absences).toEqual([{ start: "2027-04-12", end: "2027-04-14" }]);
  });

  it("carries no note field and none of the seeded reasons, for every role", async () => {
    for (const viewer of [ana, mia, omar, hana]) {
      const text = JSON.stringify(await monthAbsences(viewer, { month: "2027-03" }));
      expect(text).not.toMatch(/note/i);
      expect(text).not.toContain("SECRET-NOTE-123");
    }
  });

  it("marks company holidays in the month", async () => {
    const holiday = await state.database.client.query<{ date: string }>("SELECT to_char(date, 'YYYY-MM-DD') AS date FROM holidays WHERE date >= '2027-01-01' ORDER BY date LIMIT 1");
    const month = holiday.rows[0]!.date.slice(0, 7);
    expect((await monthAbsences(ana, { month })).holidays).toContain(holiday.rows[0]!.date);
  });
});
