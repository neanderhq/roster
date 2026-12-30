import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Viewer } from "../../lib/authz/viewer";
import { setTestClock } from "../../lib/clock";
import { parseCsv } from "../../lib/csv";
import { applyMigrations } from "../../lib/db/migrate";
import { resetEnvCache } from "../../lib/env";
import { setEmailSender } from "../../lib/email";
import { FakeSender } from "../../lib/email/fake-sender";
import { EXPORT_FILES, MANIFEST_FILE, type Manifest } from "../../features/export/files";
import { checkExport, readZip, restoreExport, verifyAgainstExport, type CheckedExport } from "../../features/export/restore";
import { exportToFile } from "../../scripts/export-business-data";
import { seedCompany, seedUserId } from "../../scripts/seed-synthetic";
import { generateCompany } from "../fixtures/company";
import { setupAuthDatabase, state, viewerFor } from "./auth/helpers";
import { jpeg } from "../support/jpeg";
import { createTestDatabase, dropTestDatabase, type DirectDatabase } from "./helpers";

let current: Viewer;
vi.mock("@/lib/authz/viewer", () => ({ requireUser: async () => current }));

setupAuthDatabase("roster_export", { seed: false });

const SESSION_TOKEN = "SEEDED-SESSION-TOKEN-0f6c2b9a";
const dir = mkdtempSync(join(tmpdir(), "roster-export-"));
const zipPath = join(dir, "export.zip");
let files: Map<string, Buffer>;
let exp: CheckedExport;
let passwordHash: string;
const targets: DirectDatabase[] = [];

async function emptyDatabase(name: string): Promise<DirectDatabase> {
  const database = await createTestDatabase(name);
  await applyMigrations(database.url);
  targets.push(database);
  return database;
}

async function useDatabase(url: string): Promise<void> {
  const globals = globalThis as { postgresPool?: { end(): Promise<void> }; rosterDb?: unknown };
  await globals.postgresPool?.end();
  delete globals.postgresPool;
  delete globals.rosterDb;
  process.env.DATABASE_URL = url;
  resetEnvCache();
}

beforeAll(async () => {
  await seedCompany(state.database.client, generateCompany(), "acceptance");
  await state.database.client.query(
    `INSERT INTO session (id, expires_at, token, user_id) VALUES ('seed-session', now() + interval '1 day', $1, $2)`,
    [SESSION_TOKEN, seedUserId("hana")],
  );
  await state.database.client.query(
    `INSERT INTO staff_pictures (staff_id, image, version) VALUES ($1, $2::bytea, left(encode(sha256($2::bytea), 'hex'), 16))`,
    [seedUserId("ana"), jpeg()],
  );
  passwordHash = (await state.database.client.query<{ password: string }>("SELECT password FROM account LIMIT 1")).rows[0]!.password;
  await exportToFile(state.database.url, zipPath, "test");
  files = await readZip(zipPath);
  exp = checkExport(files);
}, 300_000);

afterAll(async () => {
  setTestClock(null);
  setEmailSender(null);
  for (const database of targets) await dropTestDatabase(database);
  rmSync(dir, { recursive: true, force: true });
});

describe("business export", () => {
  it("lists every file in the manifest with row counts that match the database", async () => {
    const manifest = JSON.parse(files.get(MANIFEST_FILE)!.toString()) as Manifest;
    expect(Object.keys(manifest.files).sort()).toEqual([...files.keys()].filter((name) => name !== MANIFEST_FILE).sort());
    for (const file of EXPORT_FILES) {
      const { rows } = await state.database.client.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${file.table}`);
      expect(manifest.files[file.name]!.rows, file.name).toBe(rows[0]!.n);
    }
    expect(manifest.files["staff.csv"]!.rows).toBe(100);
    const latest = await state.database.client.query<{ hash: string }>("SELECT hash FROM drizzle.__drizzle_migrations ORDER BY created_at DESC LIMIT 1");
    expect(manifest.schemaVersion).toBe(latest.rows[0]!.hash);
    expect(manifest.exportedBy).toBe("test");
  });

  it("has balances_summary.csv equal to v_balance_summary", async () => {
    const view = await state.database.client.query("SELECT staff_id, year, allowance, opening, adjustments, used, pending, available FROM v_balance_summary ORDER BY staff_id, year");
    const [header, ...rows] = parseCsv(files.get("balances_summary.csv")!.toString());
    expect(header).toEqual(["staff_id", "year", "allowance", "opening", "adjustments", "used", "pending", "available"]);
    expect(rows).toEqual(view.rows.map((row) => header!.map((column) => String(row[column]))));
  });

  it("contains no secret columns and no data from excluded tables", () => {
    for (const [name, data] of files) {
      const text = data.toString();
      if (name.endsWith(".csv")) {
        const header = parseCsv(text)[0]!;
        for (const column of header) expect(column, `${name}: ${column}`).not.toMatch(/password|token|secret|session|hash/i);
      }
      expect(text.includes(SESSION_TOKEN), name).toBe(false);
      expect(text.includes(passwordHash), name).toBe(false);
    }
  });
});

describe("restore", () => {
  let target: DirectDatabase;

  beforeAll(async () => {
    target = await emptyDatabase("roster_restore");
  }, 120_000);

  it("rebuilds the company with 0 differences and the persona balances", async () => {
    const summary = await restoreExport(target.client, exp);
    expect(summary["staff.csv"]).toBe(100);
    expect(await verifyAgainstExport(target.client, exp)).toEqual([]);
    const pictures = "SELECT staff_id, image, version, updated_at FROM staff_pictures";
    expect((await target.client.query(pictures)).rows).toEqual((await state.database.client.query(pictures)).rows);
    const expected: Record<string, [number, number, number]> = { ana: [18, 0, 4], ben: [11, 5, 3], chen: [17, 3, 0], dana: [20, 0, 0], eli: [16, 0, 4] };
    for (const [key, [available, pending, used]] of Object.entries(expected)) {
      const { rows } = await target.client.query("SELECT available, pending, used FROM v_balance_summary WHERE staff_id = $1 AND year = 2027", [seedUserId(key)]);
      expect(rows[0], key).toEqual({ available, pending, used });
    }
    const statuses = await target.client.query<{ status: string; n: number }>("SELECT status, count(*)::int AS n FROM staff GROUP BY status ORDER BY status");
    expect(statuses.rows).toEqual([
      { status: "invited", n: 98 },
      { status: "deactivated", n: 2 },
    ]);
    const secrets = await target.client.query<{ n: number }>("SELECT (SELECT count(*) FROM account) + (SELECT count(*) FROM session) AS n");
    expect(Number(secrets.rows[0]!.n)).toBe(0);
    const marker = await target.client.query("SELECT actor_id, entity_type FROM audit_log WHERE action = 'system.restored'");
    expect(marker.rows).toEqual([{ actor_id: null, entity_type: "system" }]);
  });

  it("refuses a database that already has staff", async () => {
    await expect(restoreExport(target.client, exp)).rejects.toMatchObject({ name: "RestoreRefused", message: expect.stringMatching(/already has staff/) });
  });

  it("refuses a manifest with one changed byte", async () => {
    const tampered = new Map(files);
    const manifest = Buffer.from(tampered.get(MANIFEST_FILE)!);
    const at = manifest.indexOf('"sha256": "') + 11;
    manifest[at] = manifest[at] === 0x30 ? 0x31 : 0x30;
    tampered.set(MANIFEST_FILE, manifest);
    expect(() => checkExport(tampered)).toThrow(/checksum does not match/);
    const data = new Map(files);
    data.set("holidays.csv", Buffer.concat([data.get("holidays.csv")!, Buffer.from("x")]));
    expect(() => checkExport(data)).toThrow(/holidays.csv: checksum/);
  });

  it("refuses a target on a different schema version", async () => {
    const other = await emptyDatabase("roster_restore_schema");
    await other.client.query("DELETE FROM drizzle.__drizzle_migrations WHERE id = (SELECT max(id) FROM drizzle.__drizzle_migrations)");
    await expect(restoreExport(other.client, exp)).rejects.toThrow(/Schema mismatch/);
    expect((await other.client.query("SELECT count(*)::int AS n FROM staff")).rows[0].n).toBe(0);
  });

  it("finds the differences when the data does not match", async () => {
    const other = await emptyDatabase("roster_restore_diff");
    await restoreExport(other.client, exp);
    await other.client.query("UPDATE leave_entitlements SET opening_balance = opening_balance + 1 WHERE staff_id = $1 AND year = 2027", [seedUserId("ana")]);
    const differences = await verifyAgainstExport(other.client, exp);
    expect(differences.map((difference) => difference.check)).toEqual([`balance ${seedUserId("ana")} 2027 opening`, `balance ${seedUserId("ana")} 2027 available`]);
  });

  it("sends one invitation per restored active person, HR admins first", async () => {
    // Point the application connection at the restored database for the invitation services.
    await useDatabase(target.url);
    try {
    const sender = new FakeSender();
    setEmailSender(sender);
    const { sendRestoreInvites } = await import("../../features/export/invites");
    const result = await sendRestoreInvites();
    expect(result).toEqual({ invited: 98, sent: 98, failed: 0 });
    expect(sender.sent).toHaveLength(98);
    expect(new Set(sender.sent.map(({ message }) => message.to)).size).toBe(98);
    const hr = await target.client.query<{ email: string }>(`SELECT u.email FROM "user" u JOIN staff s ON s.user_id = u.id WHERE u.role = 'hr_admin' AND s.status = 'invited' ORDER BY u.email`);
    expect(sender.sent.slice(0, hr.rows.length).map(({ message }) => message.to).sort()).toEqual(hr.rows.map((row) => row.email));
    expect(sender.sent.every(({ message }) => message.kind === "invitation")).toBe(true);
    // The invitations do not count as differences.
    expect(await verifyAgainstExport(target.client, exp)).toEqual([]);
    } finally {
      await useDatabase(state.database.url);
    }
  });
});

describe("download route", () => {
  const route = async () => (await import("../../app/api/exports/business/route")).GET(new Request("http://localhost:3000/api/exports/business"));

  beforeAll(() => {
    setTestClock({ now: () => new Date("2027-02-01T09:00:00.000Z") });
  });

  it("is a 404 for employees and managers", async () => {
    for (const viewer of [viewerFor("ana", "employee"), viewerFor("mia", "manager")]) {
      current = viewer;
      expect((await route()).status).toBe(404);
    }
  });

  it("streams a checked ZIP to HR, audits it, and throttles the sixth download in an hour", async () => {
    current = viewerFor("hugo", "hr_admin", "Hugo");
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const response = await route();
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("content-disposition")).toBe('attachment; filename="roster-export-2027-02-01.zip"');
      if (attempt === 1) {
        const path = join(dir, "download.zip");
        writeFileSync(path, Buffer.from(await response.arrayBuffer()));
        expect(checkExport(await readZip(path)).manifest.exportedBy).toBe(seedUserId("hugo"));
      } else await response.arrayBuffer();
    }
    const sixth = await route();
    expect(sixth.status).toBe(429);
    const audit = await state.database.client.query<{ n: number }>("SELECT count(*)::int AS n FROM audit_log WHERE action = 'export.business_downloaded' AND actor_id = $1", [seedUserId("hugo")]);
    expect(audit.rows[0]!.n).toBe(5);
  });
});
