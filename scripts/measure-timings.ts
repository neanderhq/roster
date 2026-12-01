// pnpm acceptance:timings — page and download timings against the production container with
// the acceptance dataset. Run through `node scripts/e2e-container.mjs --timings`, which starts
// the container and passes E2E_BASE_URL, E2E_DATABASE_URL and E2E_CONTAINER.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import { chromium, request, type BrowserContext } from "@playwright/test";
import { Pool } from "pg";

const base = process.env.E2E_BASE_URL ?? "http://127.0.0.1:8080";
const WARM = Number(process.env.TIMINGS_WARM ?? 20);
const COLD = Number(process.env.TIMINGS_COLD ?? 5);
export const TARGETS = { serverP95Ms: 1000, lcpMs: 2500, exportMs: 3000 };

type Persona = "ana" | "mia" | "hana" | null;
type Target = { name: string; path: string; as: Persona; download?: boolean };
const TARGET_LIST: Target[] = [
  { name: "sign-in", path: "/sign-in", as: null },
  { name: "dashboard (Ana)", path: "/", as: "ana" },
  { name: "dashboard (Mia)", path: "/", as: "mia" },
  { name: "dashboard (Hana)", path: "/", as: "hana" },
  { name: "directory search 'an'", path: "/directory?q=an", as: "ana" },
  { name: "Ana's profile", path: "/directory/seed-ana", as: "ana" },
  { name: "new request", path: "/leave/new", as: "ana" },
  { name: "approvals (Mia)", path: "/approvals", as: "mia" },
  { name: "leave overview (Hana)", path: "/admin/leave", as: "hana" },
  { name: "calendar month", path: "/calendar", as: "ana" },
  { name: "requests CSV", path: "/api/exports/requests?year=2027", as: "hana", download: true },
  { name: "business export", path: "/api/exports/business", as: "hana", download: true },
];

type Sample = { serverMs: number; lcpMs: number | null; bytes: number; lastByteMs?: number };

const pool = new Pool({ connectionString: process.env.E2E_DATABASE_URL, max: 2 });
const percentile = (values: number[], p: number) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]! * 10) / 10;
};

async function signedIn(browser: Awaited<ReturnType<typeof chromium.launch>>, persona: Persona, index: number): Promise<BrowserContext> {
  const options = { baseURL: base, viewport: { width: 1280, height: 900 } };
  if (!persona) return browser.newContext(options);
  const api = await request.newContext({ baseURL: base, extraHTTPHeaders: { origin: base, "x-forwarded-for": `203.23.0.${index}` } });
  const response = await api.post("/api/auth/sign-in/email", { data: { email: `${persona}@roster.test`, password: "Roster-Test-Password-1" } });
  if (!response.ok()) throw new Error(`sign-in failed for ${persona}`);
  const state = await api.storageState();
  await api.dispose();
  return browser.newContext({ ...options, storageState: state });
}

async function measurePage(context: BrowserContext, target: Target): Promise<Sample> {
  const page = await context.newPage();
  await page.addInitScript(() => {
    (window as unknown as { __lcp: number }).__lcp = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) (window as unknown as { __lcp: number }).__lcp = entry.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
  });
  await page.goto(target.path, { waitUntil: "load" });
  await page.waitForTimeout(300);
  const sample = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    return { serverMs: nav.responseStart - nav.requestStart, lcpMs: (window as unknown as { __lcp: number }).__lcp || null, bytes: nav.transferSize };
  });
  await page.close();
  return sample;
}

async function measureDownload(context: BrowserContext, target: Target): Promise<Sample> {
  // Downloads are rate limited per person; clear the counters so every run is a real download.
  await pool.query("DELETE FROM throttle_events WHERE key LIKE 'export:%' OR key LIKE 'business-export:%'");
  const cookies = (await context.cookies()).map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");
  const started = performance.now();
  const response = await fetch(`${base}${target.path}`, { headers: { cookie: cookies } });
  const firstByte = performance.now() - started;
  const body = new Uint8Array(await response.arrayBuffer());
  if (!response.ok) throw new Error(`${target.name}: ${response.status}`);
  return { serverMs: firstByte, lastByteMs: performance.now() - started, lcpMs: null, bytes: body.length };
}

async function overflowAt390(context: BrowserContext, target: Target): Promise<boolean> {
  const page = await context.newPage();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(target.path);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  await page.close();
  return overflow;
}

function restartContainer() {
  const name = process.env.E2E_CONTAINER;
  if (!name) throw new Error("E2E_CONTAINER is not set");
  execFileSync("docker", ["restart", name], { stdio: "pipe" });
}

async function waitReady() {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    try {
      if ((await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1000) })).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("container did not come back");
}

const summarize = (samples: Sample[]) => ({
  runs: samples.length,
  serverP50: percentile(samples.map((s) => s.serverMs), 50),
  serverP95: percentile(samples.map((s) => s.serverMs), 95),
  lastByteP50: percentile(samples.flatMap((s) => (s.lastByteMs === undefined ? [] : [s.lastByteMs])), 50),
  lastByteP95: percentile(samples.flatMap((s) => (s.lastByteMs === undefined ? [] : [s.lastByteMs])), 95),
  lcpP50: percentile(samples.flatMap((s) => (s.lcpMs === null ? [] : [s.lcpMs])), 50),
  lcpP95: percentile(samples.flatMap((s) => (s.lcpMs === null ? [] : [s.lcpMs])), 95),
  bytesP50: percentile(samples.map((s) => s.bytes), 50),
});

async function main() {
  const browser = await chromium.launch();
  const contexts = new Map<Persona, BrowserContext>();
  const contextFor = async (persona: Persona) => {
    if (!contexts.has(persona)) contexts.set(persona, await signedIn(browser, persona, contexts.size + 1));
    return contexts.get(persona)!;
  };
  const measure = async (target: Target) => (target.download ? measureDownload : measurePage)(await contextFor(target.as), target);

  const warm = new Map<string, Sample[]>();
  const cold = new Map<string, Sample[]>();
  const overflow = new Map<string, boolean>();
  for (const target of TARGET_LIST) {
    await measure(target); // one unrecorded request, so "warm" means warm
    const samples: Sample[] = [];
    for (let run = 0; run < WARM; run += 1) samples.push(await measure(target));
    warm.set(target.name, samples);
    if (!target.download) overflow.set(target.name, await overflowAt390(await contextFor(target.as), target));
  }
  for (let run = 0; run < COLD; run += 1) {
    for (const target of TARGET_LIST) {
      restartContainer();
      await waitReady();
      cold.set(target.name, [...(cold.get(target.name) ?? []), await measure(target)]);
    }
  }

  const counts = (await pool.query(`SELECT (SELECT count(*) FROM staff)::int AS staff, (SELECT count(*) FROM leave_requests)::int AS requests,
    (SELECT count(*) FROM leave_request_events)::int AS events, (SELECT count(*) FROM audit_log)::int AS audit_rows`)).rows[0];
  const pages = TARGET_LIST.map((target) => {
    const w = summarize(warm.get(target.name)!);
    const c = summarize(cold.get(target.name) ?? []);
    const misses: string[] = [];
    if ((w.serverP95 ?? 0) >= TARGETS.serverP95Ms) misses.push(`warm p95 server ${w.serverP95} ms`);
    if (!target.download && (w.lcpP95 ?? 0) >= TARGETS.lcpMs) misses.push(`warm p95 LCP ${w.lcpP95} ms`);
    if (target.download && (w.lastByteP95 ?? 0) >= TARGETS.exportMs) misses.push(`warm p95 last byte ${w.lastByteP95} ms`);
    if (overflow.get(target.name)) misses.push("overflows at 390 px");
    return { name: target.name, path: target.path, kind: target.download ? "download" : "page", warm: w, cold: c, overflow390: overflow.get(target.name) ?? null, misses };
  });
  const result = {
    generatedAt: new Date().toISOString(),
    environment: {
      browser: `Chromium ${browser.version()}`,
      os: `${os.type()} ${os.release()} (${os.arch()})`,
      cpu: os.cpus()[0]?.model ?? "unknown",
      cpus: os.cpus().length,
      node: process.version,
      network: "none (local loopback)",
    },
    dataset: counts,
    targets: TARGETS,
    pages,
  };
  mkdirSync("test-results", { recursive: true });
  writeFileSync("test-results/timings.json", `${JSON.stringify(result, null, 2)}\n`);
  for (const page of pages) console.log(`${page.name.padEnd(26)} p50 ${page.warm.serverP50} ms  p95 ${page.warm.serverP95} ms  LCP p95 ${page.warm.lcpP95 ?? "-"}  ${page.misses.join("; ")}`);
  await browser.close();
  await pool.end();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
