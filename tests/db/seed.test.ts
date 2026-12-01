import { afterAll, beforeAll, expect, it } from "vitest";
import { applyMigrations } from "../../lib/db/migrate";
import { seedCompany } from "../../scripts/seed-synthetic";
import { generateCompany } from "../fixtures/company";
import { createTestDatabase, dropTestDatabase, type DirectDatabase } from "./helpers";

let database: DirectDatabase;

beforeAll(async () => {
  database = await createTestDatabase("roster_seed");
  await applyMigrations(database.url);
});

afterAll(async () => {
  await dropTestDatabase(database);
});

async function counts() {
  const settings = await database.client.query(
    "SELECT company_name, timezone, default_annual_allowance, version, updated_at FROM company_settings",
  );
  const departments = await database.client.query("SELECT name FROM departments ORDER BY name");
  const leave = await database.client.query(
    `SELECT (SELECT count(*) FROM holidays) AS holidays,
            (SELECT count(*) FROM leave_entitlements) AS entitlements,
            (SELECT count(*) FROM balance_adjustments) AS adjustments`,
  );
  return { settings: settings.rows, departments: departments.rows.map((r) => r.name as string), leave: leave.rows };
}

it("seeds twice and leaves identical rows", async () => {
  const company = generateCompany();
  const first = await seedCompany(database.client, company);
  expect(first).toEqual({
    loaded: ["company_settings", "holidays", "departments", "user", "staff", "account", "leave_entitlements", "balance_adjustments"],
    skipped: [],
  });
  const afterFirst = await counts();
  await seedCompany(database.client, company);
  const afterSecond = await counts();

  expect(afterSecond).toEqual(afterFirst); // including updated_at: nothing was rewritten
  expect(afterFirst.settings).toHaveLength(1);
  expect(afterFirst.settings[0]).toMatchObject({
    company_name: "Roster Test Co",
    timezone: "Africa/Addis_Ababa",
    default_annual_allowance: 20,
  });
  expect(afterFirst.leave[0]).toMatchObject({ holidays: "10", entitlements: "200" });
  expect(Number(afterFirst.leave[0].adjustments)).toBeGreaterThan(30);
  expect(afterFirst.departments).toEqual([...company.departments].sort((a, b) => a.localeCompare(b)));
});

it("skips tables that do not exist yet", async () => {
  await database.client.query("DROP TABLE departments CASCADE");
  const result = await seedCompany(database.client, generateCompany());
  expect(result.skipped).toContain("departments");
  expect(result.loaded).toContain("company_settings");
});
