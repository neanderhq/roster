import "server-only";
import { requireDatabaseUrl } from "../env";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type QueryResult, type QueryResultRow } from "pg";
import * as schema from "./schema";

const globalForPostgres = globalThis as typeof globalThis & {
  postgresPool?: Pool;
};

function getPool(): Pool {
  const connectionString = requireDatabaseUrl();
  return (globalForPostgres.postgresPool ??= new Pool({
    connectionString,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    max: 10,
  }));
}

/** The one pooled connection set for the process. Everything else borrows from it. */
export function pool(): Pool {
  return getPool();
}

export type Database = NodePgDatabase<typeof schema>;

/**
 * Drizzle over the same pool as `query()`, so the starter health check and the
 * typed data access layer never hold two competing connection sets.
 */
export function db(): Database {
  const globalForDb = globalThis as typeof globalThis & { rosterDb?: Database };
  return (globalForDb.rosterDb ??= drizzle(getPool(), {
    schema,
    casing: "snake_case",
    logger: false,
  }));
}

export function query<Row extends QueryResultRow = QueryResultRow>(
  text: string,
  values: unknown[] = [],
): Promise<QueryResult<Row>> {
  return getPool().query<Row>(text, values);
}
