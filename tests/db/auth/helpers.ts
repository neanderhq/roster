import { afterAll, beforeAll } from "vitest";
import { getAuth, resetAuth } from "../../../lib/auth/server";
import { applyMigrations } from "../../../lib/db/migrate";
import { resetEnvCache } from "../../../lib/env";
import { seedCompany, SEED_PASSWORD, seedUserId } from "../../../scripts/seed-synthetic";
import { generateCompany } from "../../fixtures/company";
import { createTestDatabase, dropTestDatabase, type DirectDatabase } from "../helpers";

export const APP_URL = "http://localhost:3000";
export { SEED_PASSWORD, seedUserId };

export const state: { database: DirectDatabase } = {} as { database: DirectDatabase };

const ENV = {
  APP_URL,
  BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-123",
  JOBS_SECRET: "j".repeat(40),
};

/** Fresh migrated and seeded database for one test file, with the auth env installed. */
export function setupAuthDatabase(name: string, { seed = true }: { seed?: boolean } = {}): void {
  beforeAll(async () => {
    state.database = await createTestDatabase(name);
    await applyMigrations(state.database.url);
    if (seed) await seedCompany(state.database.client, generateCompany());
    process.env.DATABASE_URL = state.database.url;
    Object.assign(process.env, ENV);
    resetEnvCache();
    resetAuth();
  });

  afterAll(async () => {
    resetAuth();
    const globals = globalThis as { postgresPool?: { end(): Promise<void> }; rosterDb?: unknown };
    await globals.postgresPool?.end();
    delete globals.postgresPool;
    delete globals.rosterDb;
    delete process.env.DATABASE_URL;
    for (const key of Object.keys(ENV)) delete process.env[key];
    resetEnvCache();
    await dropTestDatabase(state.database);
  });
}

let ipCounter = 0;
/** A distinct client address per call, so rate limits in one test never leak into another. */
export const freshIp = () => `10.1.${Math.floor(++ipCounter / 250)}.${(ipCounter % 250) + 1}`;

export async function authRequest(
  path: string,
  { method = "POST", body, cookie, ip = freshIp() }: { method?: string; body?: unknown; cookie?: string; ip?: string } = {},
): Promise<Response> {
  const headers: Record<string, string> = { origin: APP_URL, "x-forwarded-for": ip };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  return getAuth().handler(
    new Request(`${APP_URL}/api/auth${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

/** Turns Set-Cookie headers into a Cookie request header. */
export function cookieFrom(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0]!)
    .filter((pair) => !pair.endsWith("="))
    .join("; ");
}

export async function signIn(key: string, password = SEED_PASSWORD, ip = freshIp()) {
  const email = `${key}@roster.test`;
  const response = await authRequest("/sign-in/email", { body: { email, password }, ip });
  return { response, cookie: cookieFrom(response) };
}

export const headersWith = (cookie: string) => new Headers({ cookie });

export const viewerFor = (key: string, role: "employee" | "manager" | "hr_admin", name = key) => ({
  userId: seedUserId(key),
  role,
  email: `${key}@roster.test`,
  name,
});
