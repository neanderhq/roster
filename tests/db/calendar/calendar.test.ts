import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setTestClock } from "../../../lib/clock";
import { setEmailSender } from "../../../lib/email";
import { FakeSender } from "../../../lib/email/fake-sender";
import { timeline } from "../../../features/calendar/queries";
import { eachDate, type IsoDate } from "../../../lib/dates/iso";
import { monthOf } from "../../../lib/dates/format";
import { seedCompany, seedUserId } from "../../../scripts/seed-synthetic";
import { generateCompany } from "../../fixtures/company";
import { setupAuthDatabase, state, viewerFor } from "../auth/helpers";

setupAuthDatabase("roster_calendar", { seed: false });

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const ana = viewerFor("ana", "employee", "Ana Silva");
const omar = viewerFor("omar", "employee", "Omar Farouk");
const id = seedUserId;
const monthAbsences = (viewer: Parameters<typeof timeline>[0], { month, ...rest }: { month: string; departmentId?: string; q?: string; awayOnly?: boolean }) => {
  const { start, end } = monthOf(`${month}-01` as IsoDate);
  return timeline(viewer, { days: [...eachDate(start, end)], ...rest });
};
const names = (view: Awaited<ReturnType<typeof timeline>>) => view.people.map((person) => person.name).sort();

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

describe("who sees whom", () => {
  it("shows Ana her team and nobody else's", async () => {
    const view = await monthAbsences(ana, { month: "2027-03" });
    expect(names(view)).toEqual(["Ana Silva", "Ben Carter", "Dana Haile", "Mia Okafor"]);
    expect(names(view)).not.toContain("Omar Farouk");
    expect(view.people.find((person) => person.name === "Ana Silva")!.absences).toMatchObject([{ start: "2027-03-01", end: "2027-03-05" }]);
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
    expect(april.people.find((person) => person.name === "Ben Carter")!.absences).toMatchObject([{ start: "2027-04-12", end: "2027-04-14" }]);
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
    expect((await monthAbsences(ana, { month })).holidays.map((item) => item.date)).toContain(holiday.rows[0]!.date);
  });
});

describe("the rows", () => {
  it("puts people who are away first, then everyone else, both by name", async () => {
    const view = await monthAbsences(hana, { month: "2027-03" });
    const isAway = view.people.map((person) => person.absences.length > 0);
    expect(isAway.lastIndexOf(true)).toBe(view.away - 1);
    expect(isAway.indexOf(false)).toBe(view.away);
    const only = await monthAbsences(hana, { month: "2027-03", awayOnly: true });
    expect(only.people).toEqual(view.people.slice(0, view.away));
  });

  it("finds a name without its accents, and never someone outside the viewer's team", async () => {
    expect(names(await monthAbsences(ana, { month: "2027-03", q: "bén" }))).toEqual(["Ben Carter"]);
    expect(names(await monthAbsences(ana, { month: "2027-03", q: "omar" }))).toEqual([]);
  });

  it("carries a request to open only for someone who may see it", async () => {
    const anas = async (viewer: Parameters<typeof timeline>[0]) => (await monthAbsences(viewer, { month: "2027-03" })).people.find((person) => person.name === "Ana Silva")!.absences;
    for (const viewer of [ana, mia, hana]) expect((await anas(viewer))[0]!.requestId).toMatch(/^[0-9a-f-]{36}$/);
    const ben = viewerFor("ben", "employee", "Ben Carter");
    expect(await anas(ben)).toMatchObject([{ start: "2027-03-01", end: "2027-03-05", requestId: null }]);
  });
});
