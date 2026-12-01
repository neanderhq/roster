import { mkdirSync } from "node:fs";
import { request } from "@playwright/test";
import { authFile, BASE_URL, PASSWORD, PERSONAS } from "./helpers";

/** Signs every persona in once and saves the cookies (tests/acceptance/.auth, gitignored). */
export default async function globalSetup(): Promise<void> {
  mkdirSync("tests/acceptance/.auth", { recursive: true });
  for (const [index, persona] of PERSONAS.entries()) {
    // One client address per persona, so the sign-in limit (per address) never trips.
    const context = await request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { origin: BASE_URL, "x-forwarded-for": `203.21.0.${index + 1}` } });
    const response = await context.post("/api/auth/sign-in/email", { data: { email: `${persona}@roster.test`, password: PASSWORD } });
    if (!response.ok()) throw new Error(`sign-in failed for ${persona}: ${response.status()}`);
    await context.storageState({ path: authFile(persona) });
    await context.dispose();
  }
}
