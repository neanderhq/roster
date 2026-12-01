import { pathToFileURL } from "node:url";
import { hashPassword } from "better-auth/crypto";
import { Client } from "pg";
import { logger } from "../lib/logger";
import { getEnv, optionalMigrationUrl } from "../lib/env";
import { generateCompany, mulberry32, type Company } from "../tests/fixtures/company";

export type SeedProfile = "dev" | "acceptance";

/** Test-only password for every seeded account. Never used outside the dev and acceptance profiles. */
export const SEED_PASSWORD = "Roster-Test-Password-1";

export const seedUserId = (key: string) => `seed-${key}`;

/** Which of the tables the loader knows about exist in this database. */
async function existingTables(client: Client, wanted: string[]): Promise<Set<string>> {
  const result = await client.query<{ table_name: string }>(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = ANY($1)",
    [wanted],
  );
  return new Set(result.rows.map((row) => row.table_name));
}

/**
 * Upserts the synthetic company, keyed by natural keys (department name), so running it
 * twice leaves the same rows. Only tables that exist are touched; later phases extend
 * this loader for staff, entitlements and requests. Both profiles load the same data
 * for now; Phase 7 adds the acceptance-only request history.
 */
export async function seedCompany(
  client: Client,
  company: Company,
  profile: SeedProfile = "dev",
): Promise<{ loaded: string[]; skipped: string[] }> {
  const tables = await existingTables(client, ["company_settings", "departments", "holidays", "user", "staff", "account", "leave_entitlements", "balance_adjustments"]);
  const loaded: string[] = [];
  const skipped: string[] = [];

  if (tables.has("company_settings")) {
    const { companyName, timezone, defaultAnnualAllowance } = company.settings;
    await client.query(
      `INSERT INTO company_settings (id, company_name, timezone, default_annual_allowance)
       VALUES (1, $1, $2, $3)
       ON CONFLICT (id) DO UPDATE
         SET company_name = EXCLUDED.company_name,
             timezone = EXCLUDED.timezone,
             default_annual_allowance = EXCLUDED.default_annual_allowance,
             updated_at = now()
       WHERE (company_settings.company_name, company_settings.timezone, company_settings.default_annual_allowance)
         IS DISTINCT FROM (EXCLUDED.company_name, EXCLUDED.timezone, EXCLUDED.default_annual_allowance)`,
      [companyName, timezone, defaultAnnualAllowance],
    );
    loaded.push("company_settings");
  } else skipped.push("company_settings");

  if (tables.has("holidays")) {
    for (const holiday of company.holidays) {
      await client.query(
        "INSERT INTO holidays (date, name) VALUES ($1, $2) ON CONFLICT (date) DO NOTHING",
        [holiday.date, holiday.name],
      );
    }
    loaded.push("holidays");
  } else skipped.push("holidays");

  if (tables.has("departments")) {
    for (const name of company.departments) {
      await client.query("INSERT INTO departments (name) VALUES ($1) ON CONFLICT (name) DO NOTHING", [name]);
    }
    loaded.push("departments");
  } else skipped.push("departments");

  if (tables.has("user") && tables.has("staff")) {
    // Credential accounts exist only in the two test profiles.
    const withAccounts = tables.has("account") && (profile === "dev" || profile === "acceptance");
    await seedPeople(client, company, withAccounts, tables.has("departments"));
    loaded.push("user", "staff");
    if (tables.has("account")) loaded.push("account");
  } else skipped.push("user", "staff");

  if (tables.has("leave_entitlements") && tables.has("staff")) {
    await seedEntitlements(client, company, tables.has("balance_adjustments"));
    loaded.push("leave_entitlements");
    if (tables.has("balance_adjustments")) loaded.push("balance_adjustments");
  } else skipped.push("leave_entitlements");

  return { loaded, skipped };
}

/** Leave years that get entitlements: the last one and the current one of the fixture. */
export const SEED_YEARS = [2026, 2027] as const;

/**
 * Entitlements for everyone (from the fixture's allowance and opening balance) for 2026 and
 * 2027, plus the fixture adjustments: Ben -1 "correction", and about 38 small ones on
 * generated people that never push a balance below zero. Re-running changes nothing: rows
 * are keyed by natural keys and adjustment ids are derived from their content.
 */
async function seedEntitlements(client: Client, company: Company, withAdjustments: boolean): Promise<void> {
  for (const year of SEED_YEARS) {
    for (const person of company.people) {
      await client.query(
        `INSERT INTO leave_entitlements (staff_id, year, annual_allowance, opening_balance)
         VALUES ($1, $2, $3, $4) ON CONFLICT (staff_id, year) DO NOTHING`,
        [seedUserId(person.key), year, person.annualAllowance, person.openingBalance],
      );
    }
  }
  if (!withAdjustments) return;
  const hr = company.people.find((person) => person.role === "hr_admin");
  if (!hr) return;

  const adjustments: Array<{ key: string; year: number; delta: number; reason: string; slot: string }> = [
    { key: "ben", year: 2027, delta: -1, reason: "correction", slot: "ben-correction" },
  ];
  const random = mulberry32(company.seed + 1);
  const generated = company.people.filter((person) => person.key.startsWith("u") && person.status === "active");
  const reasons = ["Carried over from a previous employer", "Time off in lieu", "Correction after payroll check", "Long service day"];
  for (let i = 0; i < 38; i += 1) {
    const person = generated[Math.floor(random() * generated.length)]!;
    const delta = [-2, -1, 1, 2][Math.floor(random() * 4)]!;
    const taken = adjustments.filter((a) => a.key === person.key && a.year === 2027).reduce((sum, a) => sum + a.delta, 0);
    // Never let the balance (allowance + opening + adjustments) go below zero.
    if (person.annualAllowance + person.openingBalance + taken + delta < 0) continue;
    adjustments.push({ key: person.key, year: 2027, delta, reason: reasons[Math.floor(random() * reasons.length)]!, slot: `random-${i}` });
  }
  for (const adjustment of adjustments) {
    await client.query(
      `INSERT INTO balance_adjustments (id, staff_id, year, delta_days, reason, actor_id)
       VALUES (md5($1)::uuid, $2, $3, $4, $5, $6) ON CONFLICT (id) DO NOTHING`,
      [`seed-adjustment:${adjustment.slot}`, seedUserId(adjustment.key), adjustment.year, adjustment.delta, adjustment.reason, seedUserId(hr.key)],
    );
  }
}

/**
 * Users, staff and (for the dev and acceptance profiles, the only ones that exist)
 * credential accounts. Deactivated people are banned as well, as the app does.
 */
async function seedPeople(
  client: Client,
  company: Company,
  withAccounts: boolean,
  withDepartments: boolean,
): Promise<void> {
  const departments = withDepartments
    ? await client.query<{ id: string; name: string }>("SELECT id, name FROM departments")
    : { rows: [] as { id: string; name: string }[] };
  const departmentId = new Map(departments.rows.map((row) => [row.name, row.id]));
  // One salted hash for every account: the password is public test data, and hashing 100
  // times would only slow the seed down.
  const passwordHash = withAccounts ? await hashPassword(SEED_PASSWORD) : null;

  for (const person of company.people) {
    const id = seedUserId(person.key);
    const deactivated = person.status === "deactivated";
    await client.query(
      `INSERT INTO "user" (id, name, email, email_verified, role, banned, ban_reason)
       VALUES ($1, $2, $3, true, $4, $5, $6)
       ON CONFLICT (email) DO UPDATE
         SET name = EXCLUDED.name, role = EXCLUDED.role, banned = EXCLUDED.banned,
             ban_reason = EXCLUDED.ban_reason, email_verified = true, updated_at = now()
       WHERE ("user".name, "user".role, "user".banned, "user".ban_reason, "user".email_verified)
         IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.role, EXCLUDED.banned, EXCLUDED.ban_reason, true)`,
      [id, person.name, person.email, person.role, deactivated, deactivated ? "Deactivated" : null],
    );
    await client.query(
      `INSERT INTO staff (user_id, department_id, status, invited_at, activated_at, deactivated_at, deactivation_reason)
       VALUES ($1, $2, $3::staff_status, now(), now(), CASE WHEN $3 = 'deactivated' THEN now() END, $4)
       ON CONFLICT (user_id) DO UPDATE
         SET department_id = EXCLUDED.department_id, status = EXCLUDED.status,
             deactivation_reason = EXCLUDED.deactivation_reason
       WHERE (staff.department_id, staff.status, staff.deactivation_reason)
         IS DISTINCT FROM (EXCLUDED.department_id, EXCLUDED.status, EXCLUDED.deactivation_reason)`,
      [id, departmentId.get(person.department) ?? null, person.status, deactivated ? "Seeded as deactivated" : null],
    );
    if (passwordHash) {
      await client.query(
        `INSERT INTO account (id, account_id, provider_id, user_id, password)
         VALUES ($1, $2, 'credential', $2, $3)
         ON CONFLICT (id) DO NOTHING`,
        [`seed-credential-${person.key}`, id, passwordHash],
      );
    }
  }
  // Managers second, once every staff row exists.
  for (const person of company.people) {
    if (!person.managerKey) continue;
    await client.query("UPDATE staff SET manager_id = $2 WHERE user_id = $1 AND manager_id IS DISTINCT FROM $2", [
      seedUserId(person.key),
      seedUserId(person.managerKey),
    ]);
  }
  const fallback = company.people.find((person) => person.key === "hana");
  if (fallback) {
    await client.query("UPDATE company_settings SET fallback_approver_id = $1 WHERE fallback_approver_id IS NULL", [
      seedUserId(fallback.key),
    ]);
  }
}

function parseProfile(argv: string[]): SeedProfile {
  const index = argv.indexOf("--profile");
  const value = index === -1 ? "dev" : argv[index + 1];
  if (value !== "dev" && value !== "acceptance") {
    throw new Error("Usage: pnpm db:seed --profile dev|acceptance");
  }
  return value;
}

async function main(): Promise<void> {
  // Synthetic data must never be loaded into a production database.
  if (getEnv().NODE_ENV === "production") throw new Error("Refusing to seed synthetic data when NODE_ENV=production");
  const profile = parseProfile(process.argv.slice(2));
  const url = optionalMigrationUrl();
  if (!url) throw new Error("MIGRATION_DATABASE_URL (or DATABASE_URL) is not configured");
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const result = await seedCompany(client, generateCompany(), profile);
    logger.info("synthetic company seeded", { profile, loaded: result.loaded.join(","), skipped: result.skipped.join(",") });
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    logger.error("seed failed", { message: error instanceof Error ? error.message : String(error) });
    process.exit(1);
  });
}
