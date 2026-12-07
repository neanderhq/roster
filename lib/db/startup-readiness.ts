import "server-only";
import { Client } from "pg";

type StartupState = {
  ready: boolean;
  checking?: Promise<boolean>;
  retryAfter: number;
};

// Share startup state across route bundles in this process.
const processState = globalThis as typeof globalThis & { rosterStartup?: StartupState };
const state = (processState.rosterStartup ??= { ready: false, retryAfter: 0 });

async function checkStartup(connectionString: string) {
  const database = new Client({
    connectionString,
    connectionTimeoutMillis: 2000,
    statement_timeout: 2000,
    query_timeout: 2500,
  });
  try {
    await database.connect();
    // Verify the application's migrated schema without reading records.
    await database.query(`
      SELECT staff.user_id, template_initialization.completed_at
      FROM staff, template_initialization
      LIMIT 0
    `);
  } finally {
    await database.end();
  }
}

/** Returns a known readiness result or the shared in-flight startup check. */
export function startupReadiness(): boolean | Promise<boolean> {
  if (state.ready) return true;
  if (state.checking) return state.checking;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString || Date.now() < state.retryAfter) return false;

  state.checking = checkStartup(connectionString)
    .then(
      () => { state.ready = true; return true; },
      () => { state.retryAfter = Date.now() + 1000; return false; },
    )
    .finally(() => { state.checking = undefined; });
  return state.checking;
}
