import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { policyOf, authorizedAction, authorizedRoute } from "@/lib/authz/wrap";
import { policies } from "@/lib/authz/policies";
import { z } from "zod";

const root = process.cwd();

function walk(dir: string, match: (path: string) => boolean): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next") continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) found.push(...walk(path, match));
    else if (match(path)) found.push(path);
  }
  return found;
}

/** Modules that are deliberately outside the policy layer, each with its own guard. */
export const ALLOWED: Record<string, string> = {
  "app/api/health/route.ts": "public liveness probe",
  "app/api/logo/route.ts": "public: the sign-in page shows the company logo",
  "app/api/db/route.ts": "public readiness probe",
  "app/ready/route.ts": "public Cloud Run startup probe",
  "app/api/auth/[...all]/route.ts": "Better Auth handler, which authenticates itself",
  "app/api/publisher-setup/route.ts": "first admin only: same-origin request and verified publisher email link",
  "app/api/jobs/outbox/route.ts": "bearer JOBS_SECRET",
  "app/api/test/mailbox/route.ts": "E2E only: 404 unless the fixed-clock test gate is on",
  "app/sign-out/route.ts": "ends the caller's own session; works for any cookie, with an origin check",
  "app/(auth)/invite/[token]/actions.ts": "public: the invitation token is the credential",
  "app/(app)/settings/password/actions.ts": "any signed-in user, about their own account",
};

export async function findUnwrapped(files: string[]): Promise<string[]> {
  const problems: string[] = [];
  for (const file of files) {
    const key = relative(root, file).split("\\").join("/");
    if (key in ALLOWED) continue;
    const mod = (await import(file)) as Record<string, unknown>;
    for (const [name, value] of Object.entries(mod)) {
      if (typeof value !== "function") continue;
      if (/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(name) || key.endsWith("actions.ts")) {
        if (!policyOf(value)) problems.push(`${key}#${name}`);
      }
    }
  }
  return problems;
}

const isActions = (path: string) => /\/actions\.ts$/.test(path.split("\\").join("/"));
const isRoute = (path: string) => /\/route\.ts$/.test(path.split("\\").join("/"));

describe("policy registry", () => {
  const files = [
    ...walk(join(root, "features"), isActions),
    ...walk(join(root, "app"), (path) => isActions(path) || isRoute(path)),
  ];

  it("finds the modules it is meant to police", () => {
    expect(files.length).toBeGreaterThan(3);
  });

  it("allow-list entries still exist", () => {
    const keys = new Set(files.map((file) => relative(root, file).split("\\").join("/")));
    for (const key of Object.keys(ALLOWED)) expect(keys.has(key), key).toBe(true);
  });

  it("every exported action and route handler carries a policy", async () => {
    expect(await findUnwrapped(files)).toEqual([]);
  });

  it("flags an unwrapped export (temporary fixture)", async () => {
    const dir = join(root, "tests", "unit", ".registry-fixture");
    const { mkdirSync, writeFileSync, rmSync } = await import("node:fs");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "actions.ts");
    writeFileSync(file, 'export async function sneaky() { return 1; }\n');
    try {
      expect(await findUnwrapped([file])).toEqual([`tests/unit/.registry-fixture/actions.ts#sneaky`]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("every wrapped action refuses with MAINTENANCE in maintenance mode, before any other check", async () => {
    process.env.MAINTENANCE_MODE = "1";
    try {
      let checked = 0;
      for (const file of files.filter(isActions)) {
        if (relative(root, file).split("\\").join("/") in ALLOWED) continue;
        const mod = (await import(file)) as Record<string, unknown>;
        for (const [name, value] of Object.entries(mod)) {
          if (typeof value !== "function" || !policyOf(value)) continue;
          expect(await (value as (input: unknown) => Promise<unknown>)({}), name).toMatchObject({ ok: false, code: "MAINTENANCE" });
          checked += 1;
        }
      }
      expect(checked).toBeGreaterThan(10);
    } finally {
      delete process.env.MAINTENANCE_MODE;
    }
  });

  it("tags wrapped functions with the policy name", () => {
    const action = authorizedAction(policies.manageStaff, z.object({}), async () => null);
    const route = authorizedRoute(policies.viewAudit, async () => new Response());
    expect(policyOf(action)).toBe("manageStaff");
    expect(policyOf(route)).toBe("viewAudit");
  });
});
