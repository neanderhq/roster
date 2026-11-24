import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { join } from "node:path";
import { Client } from "pg";
import { getPostgresCode } from "./pg-error";
import { logger } from "../logger";
import { optionalMigrationUrl } from "../env";

// Not marked `server-only`: scripts/migrate.ts runs this outside Next.js.

const MIGRATION_LOCK_ID = 727_001;

/**
 * Applies pending migrations on a dedicated connection holding a session-level
 * advisory lock, so concurrent server starts migrate one at a time. A dedicated
 * `pg.Client` is used (never the pool) so the lock survives behind Neon's pooler.
 * Throws on failure; callers decide whether that is fatal.
 */
export async function applyMigrations(connectionString: string): Promise<void> {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_ID]);
    try {
      await migrate(drizzle(client), {
        migrationsFolder: join(process.cwd(), "drizzle"),
      });
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK_ID]);
    }
  } finally {
    await client.end();
  }
}

/**
 * Startup entry point. Skips quietly when no database is configured (the container
 * smoke test runs with no env). If a migration fails the process exits, so Cloud Run
 * keeps serving the previous revision.
 */
export async function runMigrations(): Promise<void> {
  const url = optionalMigrationUrl();
  if (!url) {
    logger.info("database not configured; skipping migrations");
    return;
  }
  try {
    await applyMigrations(url);
    logger.info("migrations applied");
  } catch (error) {
    // Log the code and message only, never the connection string.
    logger.error("migration failed", {
      code: getPostgresCode(error),
      message: error instanceof Error ? error.message : String(error),
    });
    process.exit(1);
  }
}
