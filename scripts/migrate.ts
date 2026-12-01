/**
 * The only way migrations are applied: a deliberate operator step (`pnpm db:migrate`),
 * run before the release that needs the new schema. The server never migrates at start
 * (see `docs/adr/0012-migrations-as-a-deploy-step.md`).
 *
 * Refuses to do nothing quietly: with no database configured it fails, so nobody can
 * read a successful run as "migrations were applied".
 */
import { applyMigrations } from "../lib/db/migrate";
import { getPostgresCode } from "../lib/db/pg-error";
import { optionalMigrationUrl } from "../lib/env";
import { logger } from "../lib/logger";

const url = optionalMigrationUrl();
if (!url) {
  logger.error("no database configured; set MIGRATION_DATABASE_URL (the direct owner connection) and run again");
  process.exit(1);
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
