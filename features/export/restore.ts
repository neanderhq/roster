import { createHash } from "node:crypto";
import type { ClientBase } from "pg";
import yauzl from "yauzl";
import { parseCsv } from "@/lib/csv";
import {
  COMPANY_SETTINGS_FILE,
  decodeCell,
  EXPORT_FILES,
  MANIFEST_FILE,
  SCHEMA_VERSION_SQL,
  type Manifest,
} from "./files";

// Not marked server-only: the restore and verify scripts run it outside Next.js.

export class RestoreRefused extends Error {
  override name = "RestoreRefused";
}

type Row = Record<string, string | null>;

export type CheckedExport = {
  manifest: Manifest;
  settings: Record<string, unknown>;
  /** Decoded CSV rows by file name. */
  tables: Map<string, Row[]>;
};

/** Every entry of a ZIP file, in memory. */
export function readZip(path: string): Promise<Map<string, Buffer>> {
  return new Promise((resolve, reject) => {
    yauzl.open(path, { lazyEntries: true }, (openError, zip) => {
      if (openError || !zip) return reject(openError ?? new Error("cannot open zip"));
      const files = new Map<string, Buffer>();
      zip.on("error", reject);
      zip.on("end", () => resolve(files));
      zip.on("entry", (entry: yauzl.Entry) => {
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) return reject(streamError ?? new Error("cannot read zip entry"));
          const chunks: Buffer[] = [];
          stream.on("data", (chunk: Buffer) => chunks.push(chunk));
          stream.on("error", reject);
          stream.on("end", () => {
            files.set(entry.fileName, Buffer.concat(chunks));
            zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}

function rowsOf(data: Buffer): Row[] {
  const [header, ...rows] = parseCsv(data.toString("utf8"));
  if (!header) return [];
  return rows.map((cells) => Object.fromEntries(header.map((column, index) => [column, decodeCell(cells[index] ?? "")])));
}

/**
 * Checks the manifest against the files: every listed file is present with the same SHA-256
 * and row count, and nothing unlisted is there. Any difference throws RestoreRefused.
 */
export function checkExport(files: Map<string, Buffer>): CheckedExport {
  const rawManifest = files.get(MANIFEST_FILE);
  if (!rawManifest) throw new RestoreRefused("manifest.json is missing");
  let manifest: Manifest;
  try {
    manifest = JSON.parse(rawManifest.toString("utf8")) as Manifest;
  } catch {
    throw new RestoreRefused("manifest.json is not valid JSON");
  }
  if (manifest.format !== "roster-export" || manifest.formatVersion !== 1) throw new RestoreRefused("Not a Roster export (format or version)");
  const expected = [COMPANY_SETTINGS_FILE, ...EXPORT_FILES.map((file) => file.name)];
  for (const name of [...files.keys()]) {
    if (name !== MANIFEST_FILE && !(name in manifest.files)) throw new RestoreRefused(`${name} is not listed in the manifest`);
  }
  const tables = new Map<string, Row[]>();
  for (const name of expected) {
    const entry = manifest.files[name];
    const data = files.get(name);
    if (!entry || !data) throw new RestoreRefused(`${name} is missing`);
    const sha = createHash("sha256").update(data).digest("hex");
    if (sha !== entry.sha256) throw new RestoreRefused(`${name}: checksum does not match the manifest`);
    if (name === COMPANY_SETTINGS_FILE) continue;
    const rows = rowsOf(data);
    if (rows.length !== entry.rows) throw new RestoreRefused(`${name}: ${rows.length} rows, the manifest says ${entry.rows}`);
    tables.set(name, rows);
  }
  const settings = JSON.parse(files.get(COMPANY_SETTINGS_FILE)!.toString("utf8")) as Record<string, unknown>;
  return { manifest, settings, tables };
}

/** Throws RestoreRefused unless the target has no staff and the same latest migration. */
export async function assertRestorable(client: ClientBase, manifest: Manifest): Promise<void> {
  const staff = await client.query<{ n: number }>("SELECT count(*)::int AS n FROM staff");
  if (staff.rows[0]!.n !== 0) throw new RestoreRefused("The target database already has staff. Restore only into an empty, migrated database.");
  const version = (await client.query<{ hash: string }>(SCHEMA_VERSION_SQL)).rows[0]?.hash;
  if (version !== manifest.schemaVersion) {
    throw new RestoreRefused(`Schema mismatch: the export is ${manifest.schemaVersion.slice(0, 12)}, the target is ${(version ?? "unmigrated").slice(0, 12)}. Migrate the target to the same release first.`);
  }
}

const rowsFor = (exp: CheckedExport, name: string) => exp.tables.get(name)!;

/** Inserts the rows of one file with the columns it has. Postgres casts each text value. */
async function insertAll(client: ClientBase, table: string, rows: Row[], { extra = "", extraValue = "", overriding = false } = {}) {
  if (rows.length === 0) return;
  const columns = Object.keys(rows[0]!).map((column) => `"${column}"`).join(", ");
  await client.query(
    `INSERT INTO ${table} (${columns}${extra ? `, ${extra}` : ""}) ${overriding ? "OVERRIDING SYSTEM VALUE" : ""}
     SELECT ${columns}${extraValue ? `, ${extraValue}` : ""} FROM json_populate_recordset(null::${table}, $1)`,
    [JSON.stringify(rows)],
  );
}

export type RestoreSummary = Record<string, number>;

/**
 * Rebuilds the company in an empty, migrated database, in one transaction and in dependency
 * order. No constraint or trigger is disabled, so data that breaks a rule fails the restore.
 * People get no passwords: active and invited staff come back `invited`, deactivated staff keep
 * their dates and reason. The fallback approver is left empty, because it must be an active HR
 * admin; HR sets it again in Settings once they have accepted their invitations.
 */
export async function restoreExport(client: ClientBase, exp: CheckedExport): Promise<RestoreSummary> {
  await assertRestorable(client, exp.manifest);
  const staff = rowsFor(exp, "staff.csv");
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL TimeZone = 'UTC'");
    await client.query(
      `UPDATE company_settings SET company_name = $1, timezone = $2, default_annual_allowance = $3, allowance_history = $4, carry_over_limit = $5,
         fallback_approver_id = NULL, version = version + 1, updated_at = now() WHERE id = 1`,
      [exp.settings.company_name, exp.settings.timezone, exp.settings.default_annual_allowance, JSON.stringify(exp.settings.allowance_history ?? []), exp.settings.carry_over_limit],
    );
    if (typeof exp.settings.logo === "string") {
      await client.query(
        `INSERT INTO company_logo (id, image, version) SELECT 1, image, left(encode(sha256(image), 'hex'), 16) FROM (SELECT decode($1, 'base64') AS image) AS logo`,
        [exp.settings.logo],
      );
    }
    await insertAll(client, "departments", rowsFor(exp, "departments.csv"));
    await client.query(
      `INSERT INTO "user" (id, name, email, email_verified, role, banned, ban_reason)
       SELECT id, name, email, false, role, status = 'deactivated', CASE WHEN status = 'deactivated' THEN 'Deactivated' END
       FROM json_to_recordset($1) AS x(id text, name text, email text, role text, status text)`,
      [JSON.stringify(staff)],
    );
    // One statement: the manager foreign key is checked at its end, so the order of rows does not matter.
    await client.query(
      `INSERT INTO staff (user_id, job_title, department_id, manager_id, status, invited_at, activated_at, deactivated_at, deactivation_reason, working_weekdays, start_date)
       SELECT id, title, department_id::uuid, manager_id,
              (CASE WHEN status = 'deactivated' THEN 'deactivated' ELSE 'invited' END)::staff_status,
              CASE WHEN status = 'deactivated' THEN invited_at::timestamptz ELSE now() END,
              CASE WHEN status = 'deactivated' THEN activated_at::timestamptz END,
              deactivated_at::timestamptz, deactivation_reason, working_weekdays, start_date
       FROM json_to_recordset($1) AS x(id text, title text, department_id text, manager_id text, status text,
         invited_at text, activated_at text, deactivated_at text, deactivation_reason text, working_weekdays text, start_date date)`,
      [JSON.stringify(staff)],
    );
    await client.query(
      `INSERT INTO staff_pictures (staff_id, image, version, updated_at)
       SELECT staff_id, decode(image, 'base64'), left(encode(sha256(decode(image, 'base64')), 'hex'), 16), updated_at
       FROM json_to_recordset($1) AS x(staff_id text, image text, updated_at timestamptz)`,
      [JSON.stringify(rowsFor(exp, "staff_pictures.csv"))],
    );
    await insertAll(client, "holidays", rowsFor(exp, "holidays.csv"));
    await insertAll(
      client,
      "leave_entitlements",
      // email is in the file for people reading it; the table only has the staff id.
      rowsFor(exp, "entitlements.csv").map((row) => Object.fromEntries(Object.entries(row).filter(([column]) => column !== "email"))),
    );
    await insertAll(client, "balance_adjustments", rowsFor(exp, "balance_adjustments.csv"));
    await insertAll(client, "leave_requests", rowsFor(exp, "leave_requests.csv"), { extra: "idempotency_key", extraValue: "gen_random_uuid()" });
    await insertAll(client, "leave_request_events", rowsFor(exp, "leave_request_events.csv"));
    // before/after are JSON text in the CSV; parse them so they land as objects, not strings.
    const audit = rowsFor(exp, "audit_log.csv").map((row) => ({
      ...row,
      before: row.before === null ? null : JSON.parse(row.before),
      after: row.after === null ? null : JSON.parse(row.after),
    }));
    await insertAll(client, "audit_log", audit as unknown as Row[], { overriding: true });
    await client.query("SELECT setval(pg_get_serial_sequence('audit_log', 'id'), GREATEST((SELECT max(id) FROM audit_log), 1))");
    const summary: RestoreSummary = Object.fromEntries(Object.entries(exp.manifest.files).map(([name, { rows }]) => [name, rows]));
    await client.query(
      `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, after) VALUES (NULL, 'system.restored', 'system', 'restore', $1)`,
      [
        JSON.stringify({
          generatedAt: exp.manifest.generatedAt,
          exportedBy: exp.manifest.exportedBy,
          schemaVersion: exp.manifest.schemaVersion,
          appVersion: exp.manifest.appVersion,
          fallbackApproverId: exp.settings.fallback_approver_id ?? null,
          rows: summary,
        }),
      ],
    );
    await client.query("COMMIT");
    return summary;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}

export type Difference = { check: string; expected: string; actual: string };

const BALANCE_COLUMNS = ["allowance", "opening", "adjustments", "used", "pending", "available"] as const;

/**
 * Compares the database with an export: each table's row count with the manifest, and
 * `v_balance_summary` with balances_summary.csv row by row. Audit rows written after the
 * export (the restore marker, new invitations) are not counted. An empty list means 0 differences.
 */
export async function verifyAgainstExport(client: ClientBase, exp: CheckedExport): Promise<Difference[]> {
  const differences: Difference[] = [];
  for (const file of EXPORT_FILES) {
    if (file.name === "balances_summary.csv") continue;
    const expected = exp.manifest.files[file.name]!.rows;
    let actual: number;
    if (file.table === "audit_log") {
      const ids = rowsFor(exp, file.name).map((row) => Number(row.id));
      const maxId = ids.length ? Math.max(...ids) : 0;
      actual = (await client.query<{ n: number }>("SELECT count(*)::int AS n FROM audit_log WHERE id <= $1", [maxId])).rows[0]!.n;
    } else {
      actual = (await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${file.table}`)).rows[0]!.n;
    }
    if (actual !== expected) differences.push({ check: `${file.table} rows`, expected: String(expected), actual: String(actual) });
  }

  const key = (row: Record<string, unknown>) => `${String(row.staff_id)} ${String(row.year)}`;
  const current = new Map(
    (await client.query("SELECT staff_id, year, allowance, opening, adjustments, used, pending, available FROM v_balance_summary")).rows.map((row) => [key(row), row]),
  );
  for (const row of rowsFor(exp, "balances_summary.csv")) {
    const live = current.get(key(row));
    current.delete(key(row));
    if (!live) {
      differences.push({ check: `balance ${key(row)}`, expected: "present", actual: "missing" });
      continue;
    }
    for (const column of BALANCE_COLUMNS) {
      if (String(live[column]) !== row[column]) differences.push({ check: `balance ${key(row)} ${column}`, expected: String(row[column]), actual: String(live[column]) });
    }
  }
  for (const extra of current.keys()) differences.push({ check: `balance ${extra}`, expected: "absent", actual: "present" });
  return differences;
}

export function formatDifferences(differences: Difference[]): string {
  if (differences.length === 0) return "0 differences";
  const width = Math.max(5, ...differences.map((difference) => difference.check.length));
  const lines = differences.map((d) => `${d.check.padEnd(width)}  expected ${d.expected.padEnd(10)}  actual ${d.actual}`);
  return [`${differences.length} difference(s)`, ...lines].join("\n");
}
