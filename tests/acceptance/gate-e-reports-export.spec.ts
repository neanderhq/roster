import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { checkExport, readZip, restoreExport, verifyAgainstExport } from "../../features/export/restore";
import { applyMigrations } from "../../lib/db/migrate";
import { parseCsv } from "../../lib/csv";
import { count, db, one, pageAs } from "./helpers";

test.describe.configure({ mode: "serial" });

async function csv(page: Page, path: string) {
  const response = await page.request.get(path);
  expect(response.status(), path).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  const [header, ...rest] = parseCsv(await response.text());
  const total = rest.at(-1)!;
  expect(total[0]).toBe("TOTAL");
  return { header: header!, body: rest.slice(0, -1), total };
}
const sum = (rows: string[][], column: number) => rows.reduce((total, row) => total + Number(row[column]), 0);

test("requests CSV for the company, a department and a team: file total = sum of rows = screen total", async ({ browser }) => {
  const hana = await pageAs(browser, "hana");
  const department = await one<{ id: string }>("SELECT d.id FROM departments d JOIN staff s ON s.department_id = d.id GROUP BY d.id ORDER BY count(*) DESC LIMIT 1");
  for (const query of ["year=2027", `year=2027&dept=${department.id}`]) {
    const file = await csv(hana, `/api/exports/requests?${query}`);
    const days = file.header.indexOf("Working days");
    expect(Number(file.total[days])).toBe(sum(file.body, days));
    await hana.goto(`/admin/leave?${query}`);
    const totals = hana.getByLabel("Totals for this filter");
    await expect(totals).toContainText(String(file.body.length));
    const where = query.includes("dept") ? "AND s.department_id = $1" : "";
    const expectedDays = await count(`SELECT coalesce(sum(r.working_days), 0) FROM leave_requests r JOIN staff s ON s.user_id = r.employee_id WHERE r.leave_year = 2027 ${where}`, where ? [department.id] : []);
    expect(Number(file.total[days]), query).toBe(expectedDays);
  }
  await hana.context().close();

  const mia = await pageAs(browser, "mia");
  const team = await csv(mia, "/api/exports/team-requests");
  const days = team.header.indexOf("Working days");
  expect(Number(team.total[days])).toBe(sum(team.body, days));
  const expected = await count("SELECT coalesce(sum(r.working_days), 0) FROM leave_requests r JOIN staff s ON s.user_id = r.employee_id WHERE s.manager_id = 'seed-mia'");
  expect(Number(team.total[days])).toBe(expected);
  expect(new Set(team.body.map((row) => row[0]))).toEqual(new Set(["Ana Silva", "Ben Carter", "Dana Haile"]));
  await mia.context().close();
});

test("balances CSV: file total = sum of rows = v_balance_summary", async ({ browser }) => {
  const hana = await pageAs(browser, "hana");
  const file = await csv(hana, "/api/exports/balances?year=2027");
  const view = await one<Record<string, string>>("SELECT sum(allowance) allowance, sum(available) available, sum(pending) pending, count(*) n FROM v_balance_summary WHERE year = 2027");
  expect(file.body).toHaveLength(Number(view.n));
  for (const [column, key] of [["Allowance", "allowance"], ["Available", "available"], ["Pending", "pending"]] as const) {
    const index = file.header.indexOf(column);
    expect(Number(file.total[index]), column).toBe(sum(file.body, index));
    expect(Number(file.total[index]), column).toBe(Number(view[key]));
  }
  await hana.context().close();
});

test("business export → empty database → restore → verify: 0 differences and no secrets", async ({ browser }) => {
  const hana = await pageAs(browser, "hana");
  await hana.goto("/admin/exports");
  await expect(hana.getByRole("link", { name: "Download business export (ZIP)" })).toHaveAttribute("href", "/api/exports/business");
  const response = await hana.request.get("/api/exports/business");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("application/zip");
  expect(response.headers()["cache-control"]).toBe("private, no-store");
  const dir = mkdtempSync(join(tmpdir(), "roster-gate-e-"));
  const zipPath = join(dir, "export.zip");
  writeFileSync(zipPath, await response.body());
  await hana.context().close();

  const files = await readZip(zipPath);
  const exp = checkExport(files);
  const token = await one<{ token: string }>("SELECT token FROM session ORDER BY created_at DESC LIMIT 1");
  const hash = await one<{ password: string }>("SELECT password FROM account WHERE password IS NOT NULL LIMIT 1");
  for (const [name, data] of files) {
    const text = data.toString();
    if (name.endsWith(".csv")) for (const column of parseCsv(text)[0]!) expect(column, name).not.toMatch(/password|token|secret|session|hash/i);
    expect(text.includes(token.token), name).toBe(false);
    expect(text.includes(hash.password), name).toBe(false);
  }

  // A fresh database on the same server, migrated by this release.
  const name = `roster_gate_e_${Date.now()}`;
  await db().query(`CREATE DATABASE "${name}"`);
  const url = new URL(process.env.E2E_DATABASE_URL!);
  url.pathname = `/${name}`;
  try {
    await applyMigrations(url.toString());
    const client = new Client({ connectionString: url.toString() });
    await client.connect();
    try {
      await restoreExport(client, exp);
      expect(await verifyAgainstExport(client, exp)).toEqual([]);
      writeFileSync("test-results/acceptance/restore-drill.txt", `gate E restore drill: 0 differences (${exp.manifest.files["staff.csv"]!.rows} staff, ${exp.manifest.files["leave_requests.csv"]!.rows} requests)\n`);
    } finally {
      await client.end();
    }
  } finally {
    await db().query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    rmSync(dir, { recursive: true, force: true });
  }
});
