import { afterAll, beforeAll, expect, it } from "vitest";
import { Client } from "pg";
import { applyMigrations } from "../../lib/db/migrate";
import { createTestDatabase, dropTestDatabase, type DirectDatabase } from "./helpers";

let database: DirectDatabase;
let holder: Client;

beforeAll(async () => {
  database = await createTestDatabase("roster_lock");
  holder = new Client({ connectionString: database.url });
  await holder.connect();
});

afterAll(async () => {
  await holder.end();
  await dropTestDatabase(database);
});

it("waits while another connection holds the advisory lock, then finishes", async () => {
  await holder.query("SELECT pg_advisory_lock(727001)");
  let finished = false;
  const migrator = applyMigrations(database.url).then(() => {
    finished = true;
  });

  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(finished).toBe(false);
  const waiting = await database.client.query(
    "SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted",
  );
  expect(waiting.rows[0].n).toBe(1);

  await holder.query("SELECT pg_advisory_unlock(727001)");
  await migrator;
  expect(finished).toBe(true);
});

it("lets two concurrent migrators both finish without error", async () => {
  const other = await createTestDatabase("roster_lock_pair");
  try {
    await Promise.all([applyMigrations(other.url), applyMigrations(other.url)]);
    const result = await other.client.query("SELECT count(*)::int AS n FROM company_settings");
    expect(result.rows[0].n).toBe(1);
  } finally {
    await dropTestDatabase(other);
  }
});
