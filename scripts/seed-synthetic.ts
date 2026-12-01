import { pathToFileURL } from "node:url";
import { Client } from "pg";
import { logger } from "../lib/logger";
import { getEnv, optionalMigrationUrl } from "../lib/env";
import { generateCompany, type Company } from "../tests/fixtures/company";

export type SeedProfile = "dev" | "acceptance";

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
): Promise<{ loaded: string[]; skipped: string[] }> {
  const tables = await existingTables(client, ["company_settings", "departments"]);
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

  if (tables.has("departments")) {
    for (const name of company.departments) {
      await client.query("INSERT INTO departments (name) VALUES ($1) ON CONFLICT (name) DO NOTHING", [name]);
    }
    loaded.push("departments");
  } else skipped.push("departments");

  return { loaded, skipped };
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
    const result = await seedCompany(client, generateCompany());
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
