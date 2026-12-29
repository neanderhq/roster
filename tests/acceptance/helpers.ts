import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { Pool } from "pg";

export const PASSWORD = "Roster-Test-Password-1";
export const BASE_URL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:8080";

/** People with a saved sign-in (global-setup.ts). */
export const PERSONAS = ["ana", "ben", "chen", "dana", "eli", "mia", "oscar", "omar", "hana", "hugo"] as const;
export type Persona = (typeof PERSONAS)[number];
export const authFile = (persona: string) => `tests/acceptance/.auth/${persona}.json`;
export const id = (key: string) => `seed-${key}`;

let pool: Pool | undefined;
/** Owner connection to the container's database, for asserting database state. */
export function db(): Pool {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error("E2E_DATABASE_URL is not set; run through scripts/e2e-container.mjs --acceptance");
  return (pool ??= new Pool({ connectionString: url, max: 4 }));
}

export async function one<T extends Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T> {
  const { rows } = await db().query(text, values);
  return rows[0] as T;
}

export async function count(text: string, values: unknown[] = []): Promise<number> {
  return Number(Object.values((await db().query(text, values)).rows[0] ?? { n: 0 })[0]);
}

export async function balance(key: string, year = 2027) {
  return one<{ available: number; pending: number; used: number }>(
    "SELECT available, pending, used FROM v_balance_summary WHERE staff_id = $1 AND year = $2",
    [id(key), year],
  );
}

/** A page signed in as a persona (saved state) in its own context. */
export async function pageAs(browser: Browser, persona: Persona): Promise<Page> {
  const context = await browser.newContext({ storageState: authFile(persona) });
  return context.newPage();
}

let signIns = 0;
/** Signs in anyone with the seed password, through the form. Each call uses its own client address. */
export async function signInPage(browser: Browser, email: string): Promise<Page> {
  signIns += 1;
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `203.22.${Math.floor(signIns / 250)}.${signIns % 250}` } });
  const page = await context.newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
  return page;
}

export async function pickDates(page: Page, start: string, end: string) {
  // Typing before hydration is lost, so repeat until both fields hold the values.
  await expect(async () => {
    await page.getByLabel("Start date").fill(start);
    await page.getByLabel("End date").fill(end);
    await expect(page.getByLabel("Start date")).toHaveValue(start, { timeout: 500 });
    await expect(page.getByLabel("End date")).toHaveValue(end, { timeout: 500 });
  }).toPass();
}

export async function noAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.map((v) => ({ rule: v.id, targets: v.nodes.map((n) => n.target.join(" ")) }))).toEqual([]);
}

export async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

type ManifestEntry = { workers: Record<string, unknown>; filename: string; exportedName: string };

/** Server Action ids by export name, from the built image's server-reference manifest. */
export function serverActions(): Map<string, { id: string; page: string }> {
  const path = process.env.E2E_ACTION_MANIFEST;
  if (!path) throw new Error("E2E_ACTION_MANIFEST is not set");
  const manifest = JSON.parse(readFileSync(path, "utf8")) as { node: Record<string, ManifestEntry> };
  const actions = new Map<string, { id: string; page: string }>();
  for (const [actionId, entry] of Object.entries(manifest.node)) {
    // "app/(app)/admin/leave/page" -> "/admin/leave"
    const page = Object.keys(entry.workers)[0]!.replace(/^app/, "").replace(/\/\([^)]+\)/g, "").replace(/\/page$/, "") || "/";
    actions.set(entry.exportedName, { id: actionId, page });
  }
  return actions;
}

/**
 * Calls a Server Action over HTTP, the way the browser does, with the caller's cookies. Returns
 * the status and the raw response, which carries the action's `{ ok, code }` result.
 */
export async function callAction(request: APIRequestContext, action: { id: string; page: string }, input: unknown, page = action.page) {
  const response = await request.post(page, {
    headers: { "Next-Action": action.id, "Content-Type": "text/plain;charset=UTF-8", Accept: "text/x-component", Origin: BASE_URL },
    data: JSON.stringify([input]),
    maxRedirects: 0,
  });
  const body = await response.text();
  const code = /"code":"([A-Z_]+)"/.exec(body)?.[1] ?? null;
  return { status: response.status(), body, ok: /"ok":true/.test(body), code };
}
