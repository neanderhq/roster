import { describe, expect, it } from "vitest";
import { performance } from "node:perf_hooks";
import { DIRECTORY_SORT_KEYS, loadDirectoryProfile, loadOrg, searchDirectory } from "../../features/directory/queries";
import { inviteStaff } from "../../features/staff/service";
import { seedUserId, setupAuthDatabase, state, viewerFor } from "./auth/helpers";

setupAuthDatabase("roster_directory");

const ana = viewerFor("ana", "employee", "Ana Silva");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const search = (q: string, page = 1) => searchDirectory(ana, { q, sort: { key: "name", dir: "asc" }, page });

describe("searchDirectory", () => {
  it("searches names, emails and job titles", async () => {
    const byName = await search("ana");
    expect(byName.rows.map((row) => row.name)).toContain("Ana Silva");
    expect(byName.rows.every((row) => !("status" in row))).toBe(true);

    const byEmail = await search("ROSTER.TEST");
    expect(byEmail.total).toBe(98);
    expect(byEmail.rows.map((row) => row.email)).toContain("ana@roster.test");

    await state.database.client.query(
      `UPDATE staff SET job_title = $2 WHERE user_id = $1`,
      [seedUserId("ben"), "Customer Success Specialist"],
    );
    const byTitle = await search("success specialist");
    expect(byTitle.rows.map((row) => row.name)).toEqual(["Ben Carter"]);
  });

  it("returns 25 rows per page in a stable order", async () => {
    const first = await searchDirectory(ana, { q: "ROSTER.TEST", sort: { key: "name", dir: "asc" }, page: 1 });
    const second = await searchDirectory(ana, { q: "ROSTER.TEST", sort: { key: "name", dir: "asc" }, page: 2 });
    expect(first.rows).toHaveLength(25);
    expect(second.rows).toHaveLength(25);
    expect(first.total).toBe(98);
    expect(first.rows.map((row) => row.name)).toEqual([...first.rows.map((row) => row.name)].sort((a, b) => a.localeCompare(b)));
    expect([...new Set([...first.rows, ...second.rows].map((row) => row.id))]).toHaveLength(50);
  });

  it("supports name, department and title sorting", async () => {
    const name = await searchDirectory(hana, { q: "ROSTER.TEST", sort: { key: "name", dir: "asc" }, page: 1 });
    const names = name.rows.map((row) => row.name);
    expect(names.slice(1).every((value, index) => names[index]! <= value)).toBe(true);

    const department = await searchDirectory(hana, { q: "ROSTER.TEST", sort: { key: "department", dir: "asc" }, page: 1 });
    const departmentNames = department.rows.map((row) => row.department ?? "");
    expect(departmentNames.slice(1).every((value, index) => departmentNames[index]! <= value)).toBe(true);

    const title = await searchDirectory(hana, {
      q: "Customer Success Specialist",
      sort: { key: "title", dir: "asc" },
      page: 1,
    });
    expect(title.rows.map((row) => row.name)).toEqual(["Ben Carter"]);
    expect(DIRECTORY_SORT_KEYS).toEqual(["name", "department", "title"]);
  });

  it("hides deactivated people from employees, and shows them to HR on request", async () => {
    const excluded = await search("Max");
    expect(excluded.rows).toEqual([]);

    const included = await searchDirectory(hana, { q: "Max", status: "all", sort: { key: "name", dir: "asc" }, page: 1 });
    expect(included.rows.map((row) => row.name)).toEqual(["Max Rivera"]);
    expect(included.rows[0]).toMatchObject({ status: "deactivated" });
  });

  it("shows invited people to HR only", async () => {
    const invited = await inviteStaff(hana, {
      name: "Nadia Novak",
      email: "nadia.novak@roster.test",
      role: "employee",
      managerId: seedUserId("mia"),
    });

    const asEmployee = await search("Nadia Novak");
    expect(asEmployee.rows).toEqual([]);

    const asHr = await searchDirectory(hana, { q: "Nadia Novak", sort: { key: "name", dir: "asc" }, page: 1 });
    expect(asHr.rows).toEqual([
      {
        id: invited.staffId,
        name: "Nadia Novak",
        email: "nadia.novak@roster.test",
        title: null,
        department: null,
        manager: "Mia Okafor",
        role: "employee",
        status: "invited",
        invitation: "open",
      },
    ]);
  });
});

describe("what only HR can filter by", () => {
  const by = { key: "name", dir: "asc" } as const;

  it("narrows by role and status for HR", async () => {
    const managers = await searchDirectory(hana, { role: "manager", sort: by, page: 1 });
    expect(managers.rows.length).toBeGreaterThan(0);
    expect(managers.rows.every((row) => "role" in row && row.role === "manager")).toBe(true);
    const left = await searchDirectory(hana, { status: "deactivated", sort: by, page: 1 });
    expect(left.rows.map((row) => row.name)).toContain("Max Rivera");
    expect(left.rows.every((row) => "status" in row && row.status === "deactivated")).toBe(true);
  });

  it("ignores both for everyone else, and never sends them a role or a status", async () => {
    const plain = await searchDirectory(ana, { sort: by, page: 1 });
    const asked = await searchDirectory(ana, { role: "hr_admin", status: "all", sort: by, page: 1 });
    expect(asked).toEqual(plain);
    expect(asked.rows.every((row) => !("role" in row) && !("status" in row))).toBe(true);
  });

  it("narrows by manager for everyone", async () => {
    const team = await searchDirectory(ana, { managerId: seedUserId("mia"), sort: by, page: 1 });
    expect(team.rows.length).toBeGreaterThan(0);
    expect(team.rows.every((row) => row.manager === "Mia Okafor")).toBe(true);
  });
});

describe("profile privacy", () => {
  it("gates leave and not-found profiles", async () => {
    const omar = viewerFor("omar", "employee", "Omar Farouk");
    const unrelated = await loadDirectoryProfile(omar, seedUserId("ana"));
    expect(unrelated?.showLeave).toBe(false);
    expect(unrelated?.person.name).toBe("Ana Silva");

    const manager = await loadDirectoryProfile(mia, seedUserId("ana"));
    expect(manager?.showLeave).toBe(true);
    expect(manager?.person.managerName).toBe("Mia Okafor");

    const self = await loadDirectoryProfile(ana, seedUserId("ana"));
    expect(self?.showLeave).toBe(true);

    const hr = await loadDirectoryProfile(hana, seedUserId("max"));
    expect(hr?.person.status).toBe("deactivated");
    expect(hr?.showLeave).toBe(true);

    expect(await loadDirectoryProfile(ana, seedUserId("max"))).toBeNull();
    expect(await loadDirectoryProfile(ana, "unknown-person")).toBeNull();
  });
});

describe("performance", () => {
  it("keeps the 95th percentile under 300 ms over 20 searches", async () => {
    const timings: number[] = [];
    for (let index = 0; index < 20; index += 1) {
      const started = performance.now();
      await search("an");
      timings.push(performance.now() - started);
    }
    const sorted = [...timings].sort((a, b) => a - b);
    const p95 = sorted[Math.ceil(0.95 * sorted.length) - 1]!;
    expect(p95).toBeLessThan(300);
  });
});

describe("the org chart", () => {
  it("holds the people the viewer finds in the directory, and nothing else about them", async () => {
    const people = await loadOrg(ana);
    const { rows } = await state.database.client.query("SELECT count(*)::int AS n FROM staff WHERE status = 'active'");
    expect(people).toHaveLength(rows[0].n);
    expect(people.find((person) => person.id === seedUserId("max"))).toBeUndefined();
    expect(people.find((person) => person.id === seedUserId("ben"))?.managerId).toBe(seedUserId("mia"));
    expect(Object.keys(people[0]!).sort()).toEqual(["department", "departmentId", "id", "managerId", "name", "title"]);
  });

  it("says when nobody has a title, so the list can leave the column out", async () => {
    expect((await search("")).hasTitles).toBe(true);
    await state.database.client.query("CREATE TEMP TABLE kept_titles AS SELECT user_id, job_title FROM staff");
    await state.database.client.query("UPDATE staff SET job_title = NULL");
    expect((await search("")).hasTitles).toBe(false);
    await state.database.client.query("UPDATE staff s SET job_title = k.job_title FROM kept_titles k WHERE k.user_id = s.user_id");
  });
});
