import { afterAll, beforeAll, expect, it } from "vitest";
import { applyMigrations } from "../../lib/db/migrate";
import { createTestDatabase, dropTestDatabase, type DirectDatabase } from "./helpers";

let database: DirectDatabase;

beforeAll(async () => {
  database = await createTestDatabase("roster_migrations");
  await applyMigrations(database.url);
  // A second run must be a no-op.
  await applyMigrations(database.url);
});

afterAll(async () => {
  await dropTestDatabase(database);
});

it("records every migration exactly once", async () => {
  const result = await database.client.query("SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations");
  expect(result.rows[0].n).toBe(11);
});

it("creates the three extensions", async () => {
  const result = await database.client.query<{ extname: string }>(
    "SELECT extname FROM pg_extension WHERE extname IN ('citext','pg_trgm','btree_gist') ORDER BY extname",
  );
  expect(result.rows.map((row) => row.extname)).toEqual(["btree_gist", "citext", "pg_trgm"]);
});

it("seeds exactly one company_settings row", async () => {
  const result = await database.client.query("SELECT company_name, default_annual_allowance FROM company_settings");
  expect(result.rows).toEqual([{ company_name: "Roster", default_annual_allowance: 20 }]);
});

it("refuses a second company_settings row", async () => {
  await expect(database.client.query("INSERT INTO company_settings (id) VALUES (2)")).rejects.toThrow(
    /company_settings_id_is_one/,
  );
});

it("treats department names case-insensitively", async () => {
  await database.client.query("INSERT INTO departments (name) VALUES ('Engineering')");
  await expect(database.client.query("INSERT INTO departments (name) VALUES ('engineering')")).rejects.toThrow(
    /departments_name_key/,
  );
});
