import { sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { applyMigrations } from "../../lib/db/migrate";
import { resetEnvCache } from "../../lib/env";
import { withTransaction } from "../../lib/db/tx";
import { createTestDatabase, dropTestDatabase, type DirectDatabase } from "./helpers";

let database: DirectDatabase;

beforeAll(async () => {
  database = await createTestDatabase("roster_tx");
  await applyMigrations(database.url);
  process.env.DATABASE_URL = database.url;
  resetEnvCache();
});

afterAll(async () => {
  const globals = globalThis as { postgresPool?: { end(): Promise<void> }; rosterDb?: unknown };
  await globals.postgresPool?.end();
  delete globals.postgresPool;
  delete globals.rosterDb;
  delete process.env.DATABASE_URL;
  resetEnvCache();
  await dropTestDatabase(database);
});

const pgError = (code: string) => Object.assign(new Error(`pg ${code}`), { code });

it("retries a 40001 failure once and then succeeds", async () => {
  let calls = 0;
  const result = await withTransaction(async () => {
    calls += 1;
    if (calls === 1) throw pgError("40001");
    return "done";
  });
  expect(result).toBe("done");
  expect(calls).toBe(2);
});

it("does not retry a 23505 error", async () => {
  let calls = 0;
  await expect(
    withTransaction(async () => {
      calls += 1;
      throw pgError("23505");
    }),
  ).rejects.toMatchObject({ code: "23505" });
  expect(calls).toBe(1);
});

it("gives up after the retry budget", async () => {
  let calls = 0;
  await expect(
    withTransaction(
      async () => {
        calls += 1;
        throw pgError("40P01");
      },
      { retries: 2 },
    ),
  ).rejects.toMatchObject({ code: "40P01" });
  expect(calls).toBe(3);
});

it("commits work and rolls back on failure", async () => {
  await withTransaction(async (tx) => {
    await tx.execute(sql`INSERT INTO departments (name) VALUES ('Kept')`);
  });
  await expect(
    withTransaction(async (tx) => {
      await tx.execute(sql`INSERT INTO departments (name) VALUES ('Dropped')`);
      throw new Error("boom");
    }),
  ).rejects.toThrow("boom");
  const names = await database.client.query<{ name: string }>("SELECT name FROM departments");
  expect(names.rows.map((row) => row.name)).toEqual(["Kept"]);
});
