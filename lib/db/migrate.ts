import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { join } from "node:path";
import { Client } from "pg";

// Not marked `server-only`: scripts/migrate.ts and the database tests run this
// outside Next.js. Nothing in the application calls it; migrations are a
// deliberate step (`pnpm db:migrate`), never a side effect of the server booting.

const MIGRATION_LOCK_ID = 727_001;

/**
 * Applies pending migrations on a dedicated connection holding a session-level
 * advisory lock, so concurrent migrators run one at a time. A dedicated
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
