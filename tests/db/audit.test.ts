import { afterAll, beforeAll, expect, it } from "vitest";
import { applyMigrations } from "../../lib/db/migrate";
import { createTestDatabase, dropTestDatabase, type DirectDatabase } from "./helpers";

let database: DirectDatabase;

beforeAll(async () => {
  database = await createTestDatabase("roster_audit");
  await applyMigrations(database.url);
});

afterAll(async () => {
  await dropTestDatabase(database);
});

it("accepts inserts", async () => {
  const result = await database.client.query(
    "INSERT INTO audit_log (actor_id, action, entity_type, entity_id) VALUES (NULL, 'create', 'settings', '1') RETURNING id",
  );
  expect(result.rowCount).toBe(1);
});

it("rejects UPDATE and DELETE with 'append-only table'", async () => {
  await database.client.query(
    "INSERT INTO audit_log (action, entity_type, entity_id) VALUES ('create', 'settings', '1')",
  );
  await expect(database.client.query("UPDATE audit_log SET action = 'changed'")).rejects.toThrow(/append-only table/);
  await expect(database.client.query("DELETE FROM audit_log")).rejects.toThrow(/append-only table/);
});
