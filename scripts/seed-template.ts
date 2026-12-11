import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { Client } from "pg";
import { requireDatabaseUrl } from "../lib/env";
import { seedCompany, seedUserId, SEED_PASSWORD } from "./seed-synthetic";
import { addDays, isWeekend, parseIsoDate } from "../lib/dates/iso";
import { generateCompany } from "../tests/fixtures/company";

/** Atomic, empty-install-only initialization. A retry never repairs or resets user data. */
export async function initializeTemplate(client: Client, password: string): Promise<boolean> {
  if (password.length < 24 || password === SEED_PASSWORD) throw new Error("DEMO_PASSWORD must be generated and at least 24 characters");
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(727002)");
    const marker = await client.query("SELECT id FROM template_initialization WHERE id = 'roster'");
    if (marker.rowCount) { await client.query("COMMIT"); return false; }
    const existing = await client.query('SELECT 1 FROM "user" LIMIT 1');
    if (existing.rowCount) throw new Error("Template initialization requires an empty installation; existing accounts are preserved");
    const company = generateCompany();
    company.settings.companyName = "Northstar Studio";
    company.settings.timezone = "UTC";
    await seedCompany(client, company, "dev", password);
    // Current-year allowances remain useful after the original acceptance fixture years.
    const year = new Date().getUTCFullYear();
    await client.query(`INSERT INTO leave_entitlements (staff_id, year, annual_allowance, opening_balance)
      SELECT user_id, $1, 20, 0 FROM staff ON CONFLICT DO NOTHING`, [year]);
    // Small illustrative history, all fictional: two closed requests and a future request.
    for (const [person, status, month] of [["ana", "approved", 2], ["ben", "rejected", 3], ["dana", "pending", 12]] as const) {
      let date = parseIsoDate(`${year}-${String(month).padStart(2, "0")}-10`)!;
      while (isWeekend(date)) date = addDays(date, 1);
      const id = randomUUID();
      const employee = seedUserId(person), manager = seedUserId("mia");
      await client.query(`INSERT INTO leave_requests
        (id, employee_id, leave_year, start_date, end_date, working_days, status, idempotency_key, decided_by, decided_at, decision_note)
        VALUES ($1, $2, $3, $4, $4, 1, $5, $6, $7, CASE WHEN $7::text IS NOT NULL THEN now() END, $8)`,
      [id, employee, year, date, status, randomUUID(), status === "pending" ? null : manager, status === "rejected" ? "Please choose another date" : null]);
      await client.query(`INSERT INTO leave_request_events (request_id, revision, from_status, to_status, actor_id, start_date, end_date, working_days)
        VALUES ($1, 1, NULL, 'pending', $2, $3, $3, 1)`, [id, employee, date]);
      if (status !== "pending") await client.query(`INSERT INTO leave_request_events
        (request_id, revision, from_status, to_status, actor_id, start_date, end_date, working_days)
        VALUES ($1, 1, 'pending', $2, $3, $4, $4, 1)`, [id, status, manager, date]);
    }
    await client.query("INSERT INTO template_initialization (id) VALUES ('roster')");
    await client.query("COMMIT");
    return true;
  } catch (error) { await client.query("ROLLBACK"); throw error; }
}

async function main() {
  const client = new Client({ connectionString: requireDatabaseUrl() });
  await client.connect();
  try {
    if (process.argv.includes("--initial-publish")) {
      await client.query('SELECT id FROM "user" LIMIT 0');
      return;
    }
    const created = await initializeTemplate(client, process.env.DEMO_PASSWORD ?? "");
    console.log(created ? "Fictional Roster workspace initialized" : "Workspace already initialized; existing data preserved");
  } finally { await client.end(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : "Initialization failed"); process.exitCode = 1; });
}
