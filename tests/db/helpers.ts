import { Client } from "pg";

/** Owner connection used to create and drop throwaway databases. */
export function ownerUrl(): string {
  const url = process.env.TEST_DATABASE_URL ?? process.env.MIGRATION_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is not configured");
  return url;
}

export type DirectDatabase = {
  client: Client;
  database: string;
  url: string;
};

export function toDatabaseUrl(connectionString: string, database: string): string {
  const url = new URL(connectionString);
  url.pathname = `/${database}`;
  return url.toString();
}

async function withAdmin<T>(fn: (admin: Client) => Promise<T>): Promise<T> {
  const admin = new Client({ connectionString: ownerUrl() });
  await admin.connect();
  try {
    return await fn(admin);
  } finally {
    await admin.end();
  }
}

export async function createTestDatabase(name: string): Promise<DirectDatabase> {
  const database = `${name}_${process.pid}_${Date.now()}`.toLowerCase();
  await withAdmin((admin) => admin.query(`CREATE DATABASE "${database}"`));
  const url = toDatabaseUrl(ownerUrl(), database);
  const client = new Client({ connectionString: url });
  await client.connect();
  return { client, database, url };
}

export async function dropTestDatabase(db: DirectDatabase): Promise<void> {
  await db.client.end().catch(() => undefined);
  await withAdmin(async (admin) => {
    await admin.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
      [db.database],
    );
    await admin.query(`DROP DATABASE IF EXISTS "${db.database}"`);
  });
}
