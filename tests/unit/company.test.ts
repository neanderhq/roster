import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { generateCompany, serializeCompany, type Person } from "../fixtures/company";

const company = generateCompany();
const byKey = new Map(company.people.map((p) => [p.key, p]));
const get = (key: string): Person => {
  const person = byKey.get(key);
  if (!person) throw new Error(`missing persona ${key}`);
  return person;
};
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

describe("synthetic company", () => {
  it("is deterministic and matches the committed snapshot byte for byte", () => {
    expect(generateCompany()).toEqual(generateCompany());
    const snapshot = readFileSync("tests/fixtures/company.snapshot.json", "utf8");
    expect(sha256(serializeCompany(company))).toBe(sha256(snapshot));
  });

  it("changes with the seed", () => {
    expect(serializeCompany(generateCompany(1))).not.toBe(serializeCompany(company));
  });

  it("has exactly 100 people: 2 HR, 12 managers, 86 employees, 2 deactivated", () => {
    const count = (predicate: (p: Person) => boolean) => company.people.filter(predicate).length;
    expect(company.people).toHaveLength(100);
    expect(count((p) => p.role === "hr_admin")).toBe(2);
    expect(count((p) => p.role === "manager")).toBe(12);
    expect(count((p) => p.role === "employee")).toBe(86);
    expect(count((p) => p.status === "deactivated")).toBe(2);
  });

  it("has unique keys and unique lower-case .test emails", () => {
    expect(new Set(company.people.map((p) => p.key)).size).toBe(100);
    const emails = company.people.map((p) => p.email);
    expect(new Set(emails).size).toBe(100);
    for (const email of emails) expect(email).toMatch(/^[a-z.]+@roster\.test$/);
  });

  it("has six departments and every person belongs to one", () => {
    expect(company.departments).toHaveLength(6);
    for (const p of company.people) expect(company.departments).toContain(p.department);
  });

  it("resolves every managerKey, without loops, to a person who can manage", () => {
    for (const p of company.people) {
      const seen = new Set<string>([p.key]);
      let current = p;
      while (current.managerKey) {
        const manager = byKey.get(current.managerKey);
        expect(manager, `${p.key} manager`).toBeDefined();
        expect(["manager", "hr_admin"]).toContain(manager!.role);
        expect(seen.has(manager!.key), `loop at ${p.key}`).toBe(false);
        seen.add(manager!.key);
        current = manager!;
      }
    }
    expect(company.people.filter((p) => p.managerKey === null).map((p) => p.key)).toEqual(["hana"]);
  });

  it("keeps whole-day allowances and balances in range", () => {
    const count = (n: number) => company.people.filter((p) => p.annualAllowance === n).length;
    expect(count(25)).toBe(5);
    expect(count(15)).toBe(3);
    expect(count(20)).toBe(92);
    for (const p of company.people) {
      expect(p.openingBalance).toBeGreaterThanOrEqual(-2);
      expect(p.openingBalance).toBeLessThanOrEqual(5);
    }
  });

  it("defines the personas with the stated relationships", () => {
    expect(get("hana")).toMatchObject({ email: "hana@roster.test", role: "hr_admin", managerKey: null });
    expect(get("hugo")).toMatchObject({ email: "hugo@roster.test", role: "hr_admin", managerKey: "hana" });
    for (const key of ["mia", "chen", "oscar", "max"]) {
      expect(get(key).role).toBe("manager");
      expect(["hana", "hugo"]).toContain(get(key).managerKey);
    }
    for (const key of ["ana", "ben", "dana"]) {
      expect(get(key)).toMatchObject({ role: "employee", managerKey: "mia" });
    }
    expect(company.people.filter((p) => p.managerKey === "mia").map((p) => p.key).sort()).toEqual(["ana", "ben", "dana"]);
    expect(get("eli")).toMatchObject({ role: "employee", managerKey: "max" });
    expect(get("omar")).toMatchObject({ role: "employee", managerKey: "oscar" });
    expect(get("omar").managerKey).not.toBe(get("ana").managerKey);
    expect(get("ana").openingBalance).toBe(2);
    for (const key of ["hana", "hugo", "mia", "chen", "oscar", "max", "ana", "ben", "dana", "eli", "omar"]) {
      expect(get(key).email).toBe(`${key}@roster.test`);
    }
  });

  it("sets up the fallback path: deactivated Max with six reports", () => {
    expect(get("max").status).toBe("deactivated");
    const reports = company.people.filter((p) => p.managerKey === "max");
    expect(reports).toHaveLength(6);
    for (const report of reports) expect(report.status).toBe("active");
    const deactivated = company.people.filter((p) => p.status === "deactivated");
    expect(deactivated.map((p) => p.role).sort()).toEqual(["employee", "manager"]);
  });

  it("carries the synthetic holidays and company settings", () => {
    expect(company.holidays.filter((h) => h.date.startsWith("2027")).map((h) => h.date)).toEqual([
      "2027-01-07", "2027-03-02", "2027-04-30", "2027-05-05", "2027-09-27",
    ]);
    expect(company.holidays.filter((h) => h.date.startsWith("2026")).map((h) => h.date)).toEqual([
      "2026-01-07", "2026-03-02", "2026-05-01", "2026-05-05", "2026-09-28",
    ]);
    expect(company.settings).toEqual({
      companyName: "Roster Test Co",
      timezone: "Africa/Addis_Ababa",
      defaultAnnualAllowance: 20,
    });
  });
});
