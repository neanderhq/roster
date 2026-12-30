// What the business export contains. No server-only imports: unit tests read these lists,
// and the restore and verify scripts share them with the builder.

/** Tables whose rows never leave the database: credentials, sessions, tokens and transient state. */
export const EXCLUDED_TABLES = [
  "account",
  "session",
  "verification",
  "rate_limit",
  "invitations",
  "email_outbox",
  "import_batches",
  "import_rows",
  "throttle_events",
] as const;

export type ExportFile = {
  name: string;
  /** The table a restore writes and a verify counts. */
  table: string;
  sql: string;
};

/*
 * One query per CSV file, in restore (dependency) order. The export transaction sets
 * TimeZone to UTC, so `::text` timestamps are exact and restore back unchanged.
 */
export const EXPORT_FILES: readonly ExportFile[] = [
  {
    name: "departments.csv",
    table: "departments",
    sql: `SELECT id, name::text AS name, archived_at::text AS archived_at FROM departments ORDER BY name`,
  },
  {
    name: "staff.csv",
    table: "staff",
    sql: `SELECT s.user_id AS id, u.name, u.email, s.job_title AS title, s.department_id, d.name::text AS department,
            u.role, s.manager_id, m.email AS manager_email, s.status,
            s.invited_at::text AS invited_at, s.activated_at::text AS activated_at,
            s.deactivated_at::text AS deactivated_at, s.deactivation_reason, s.working_weekdays, s.start_date::text AS start_date
          FROM staff s
          JOIN "user" u ON u.id = s.user_id
          LEFT JOIN departments d ON d.id = s.department_id
          LEFT JOIN "user" m ON m.id = s.manager_id
          ORDER BY u.email`,
  },
  {
    name: "staff_pictures.csv",
    table: "staff_pictures",
    sql: `SELECT staff_id, translate(encode(image, 'base64'), E'\\n', '') AS image, updated_at::text AS updated_at FROM staff_pictures ORDER BY staff_id`,
  },
  {
    name: "holidays.csv",
    table: "holidays",
    sql: `SELECT date::text AS date, name FROM holidays ORDER BY date`,
  },
  {
    name: "entitlements.csv",
    table: "leave_entitlements",
    sql: `SELECT e.staff_id, u.email, e.year, e.annual_allowance, e.opening_balance, e.carried_over
          FROM leave_entitlements e JOIN "user" u ON u.id = e.staff_id
          ORDER BY u.email, e.year`,
  },
  {
    name: "balance_adjustments.csv",
    table: "balance_adjustments",
    sql: `SELECT id, staff_id, year, delta_days, reason, actor_id, created_at::text AS created_at
          FROM balance_adjustments ORDER BY created_at, id`,
  },
  {
    name: "leave_requests.csv",
    table: "leave_requests",
    sql: `SELECT id, employee_id, leave_year, kind, start_date::text AS start_date, end_date::text AS end_date, starts_at_noon, ends_at_noon, working_days,
            status, revision, note, recorded_by, decided_by, decided_at::text AS decided_at, decision_note,
            created_at::text AS created_at, updated_at::text AS updated_at
          FROM leave_requests ORDER BY created_at, id`,
  },
  {
    name: "leave_request_events.csv",
    table: "leave_request_events",
    sql: `SELECT id, request_id, revision, from_status, to_status, actor_id, kind, start_date::text AS start_date,
            end_date::text AS end_date, starts_at_noon, ends_at_noon, working_days, note, created_at::text AS created_at
          FROM leave_request_events ORDER BY created_at, id`,
  },
  {
    name: "balances_summary.csv",
    table: "v_balance_summary",
    sql: `SELECT staff_id, year, allowance, opening, adjustments, used, pending, available
          FROM v_balance_summary ORDER BY staff_id, year`,
  },
  {
    name: "audit_log.csv",
    table: "audit_log",
    sql: `SELECT id, actor_id, action, entity_type, entity_id, before, after, request_id, ip, created_at::text AS created_at
          FROM audit_log ORDER BY id`,
  },
];

export const COMPANY_SETTINGS_FILE = "company_settings.json";
export const MANIFEST_FILE = "manifest.json";

export const COMPANY_SETTINGS_SQL = `SELECT company_name, timezone, default_annual_allowance, allowance_history, carry_over_limit, fallback_approver_id,
    (SELECT encode(image, 'base64') FROM company_logo) AS logo
  FROM company_settings WHERE id = 1`;

export const SCHEMA_VERSION_SQL = `SELECT hash FROM drizzle.__drizzle_migrations ORDER BY created_at DESC, id DESC LIMIT 1`;

export type Manifest = {
  format: "roster-export";
  formatVersion: 1;
  schemaVersion: string;
  appVersion: string;
  generatedAt: string;
  exportedBy: string;
  files: Record<string, { rows: number; sha256: string }>;
};

/*
 * Cell encoding. Text that a spreadsheet would run as a formula gets a leading apostrophe
 * (lib/csv). To keep that reversible, text that already starts with an apostrophe gets one
 * more, so a restore strips exactly one. An empty cell restores as NULL.
 */
export function encodeCell(value: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return value;
  if (typeof value === "string") return value.startsWith("'") ? `'${value}` : value;
  if (typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

export function decodeCell(cell: string): string | null {
  if (cell === "") return null;
  return cell.startsWith("'") ? cell.slice(1) : cell;
}
