import "server-only";
import { Client } from "pg";

type StartupState = {
  ready: boolean;
  checking?: Promise<boolean>;
  retryAfter: number;
};

// Share startup state across route bundles in this process.
const processState = globalThis as typeof globalThis & {
  rosterStartup?: StartupState;
  rosterDatabaseCheck?: Promise<boolean>;
};
const state = (processState.rosterStartup ??= { ready: false, retryAfter: 0 });

async function queryProbe(connectionString: string, statement: string) {
  const database = new Client({
    connectionString,
    connectionTimeoutMillis: 2000,
    statement_timeout: 2000,
    query_timeout: 2500,
  });
  let connectionError: Error | undefined;
  database.on("error", error => { connectionError = error; });
  try {
    await database.connect();
    await database.query(statement);
  } finally {
    await database.end();
  }
  if (connectionError) throw connectionError;
}

/** Returns a known readiness result or the shared in-flight startup check. */
export function startupReadiness(): boolean | Promise<boolean> {
  if (state.ready) return true;
  if (state.checking) return state.checking;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString || Date.now() < state.retryAfter) return false;

  state.checking = queryProbe(connectionString, `
    SELECT staff.user_id, template_initialization.completed_at
    FROM staff, template_initialization
    LIMIT 0
  `)
    .then(
      () => { state.ready = true; return true; },
      () => { state.retryAfter = Date.now() + 1000; return false; },
    )
    .finally(() => { state.checking = undefined; });
  return state.checking;
}


/** Coalesce concurrent liveness probes without retaining a previous success. */
export function databaseReadiness(): boolean | Promise<boolean> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return false;
  return (processState.rosterDatabaseCheck ??= queryProbe(connectionString, "SELECT 1")
    .then(() => true, () => false)
    .finally(() => { processState.rosterDatabaseCheck = undefined; }));
}
