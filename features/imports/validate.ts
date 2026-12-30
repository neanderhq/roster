import { importRowSchema, type ExistingStaff, type ImportRow } from "./schema";

export type ImportRowInput = { rowNumber: number; values: Record<string, string> };
export type RowFieldError = { field: string; message: string };

export type ValidatedImportRow =
  | {
      rowNumber: number;
      action: "create" | "update" | "unchanged";
      row: ImportRow;
      targetStaffId?: string;
      diff?: Record<string, { from: unknown; to: unknown }>;
    }
  | { rowNumber: number; action: "error"; row: ImportRow | null; errors: RowFieldError[] };

type InternalRow = {
  values: Record<string, string>;
  rowNumber: number;
  row: ImportRow | null;
  action: "create" | "update" | "unchanged" | "error";
  targetStaffId?: string;
  diff?: Record<string, { from: unknown; to: unknown }>;
  errors?: RowFieldError[];
};

const filled = (value: string | undefined) => (value ?? "").trim() !== "";

/**
 * A column that is not in the file changes nothing: for people already on the list its current
 * value is filled in. An empty role is filled in too, so nobody is demoted by a blank cell.
 */
export function keepMissing(rows: ImportRowInput[], staff: ExistingStaff[]): ImportRowInput[] {
  const byEmail = new Map(staff.map((person) => [lower(person.email)!, person]));
  return rows.map((row) => {
    const person = byEmail.get(lower(row.values.email) ?? "");
    if (!person) return row;
    const current = { job_title: person.jobTitle ?? "", department: person.departmentName ?? "", manager_email: managerEmailFor(person, staff) ?? "" };
    return { ...row, values: { ...current, ...row.values, role: filled(row.values.role) ? row.values.role! : person.role } };
  });
}

const lower = (value: string | null | undefined) => value?.trim().toLowerCase() ?? null;

function addError(row: InternalRow, field: string, message: string) {
  row.action = "error";
  row.errors = [...(row.errors ?? []), { field, message }];
}

function parsedRows(rows: ImportRowInput[]): InternalRow[] {
  return rows.map(({ rowNumber, values }) => {
    const parsed = importRowSchema.safeParse(values);
    return parsed.success
      ? { rowNumber, values, row: parsed.data, action: "create" }
      : {
          rowNumber,
          values,
          row: null,
          action: "error",
          errors: parsed.error.issues.map((issue) => ({ field: String(issue.path[0] ?? "row"), message: issue.message })),
        };
  });
}

function checkDuplicateEmails(rows: InternalRow[]) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const email = row.row?.email;
    if (email) counts.set(email, (counts.get(email) ?? 0) + 1);
  }
  for (const row of rows) {
    if (row.action !== "error" && row.row?.email && (counts.get(row.row.email) ?? 0) > 1) {
      addError(row, "email", "This email appears more than once in the file");
    }
  }
}

function idForEmail(email: string, byEmail: Map<string, ExistingStaff>, rows: InternalRow[]) {
  const existing = byEmail.get(email);
  if (existing) return existing.id;
  const row = rows.find((candidate) => candidate.row?.email === email);
  return row ? `new:${row.rowNumber}` : null;
}

function mergedStaff(staff: ExistingStaff[], rows: InternalRow[]) {
  const byEmail = new Map(staff.map((person) => [lower(person.email)!, person]));
  const byId = new Map(staff.map((person) => [person.id, { ...person }]));

  for (const row of rows) {
    if (row.action === "error" || !row.row) continue;
    const existing = byEmail.get(row.row.email);
    const id = existing?.id ?? `new:${row.rowNumber}`;
    row.targetStaffId = existing?.id;
    const managerId = row.row.manager_email ? idForEmail(row.row.manager_email, byEmail, rows) : null;
    byId.set(id, {
      id,
      email: row.row.email,
      name: row.row.full_name,
      jobTitle: row.row.job_title ?? null,
      departmentName: row.row.department ?? null,
      managerId,
      role: row.row.role,
      status: existing?.status ?? "active",
    });
  }
  return { byEmail, byId };
}

function checkManagerRoles(rows: InternalRow[], merged: Map<string, ExistingStaff>, byEmail: Map<string, ExistingStaff>) {
  const mergedByEmail = new Map([...merged.values()].map((person) => [lower(person.email)!, person]));
  for (const row of rows) {
    if (row.action === "error" || !row.row?.manager_email) continue;
    const manager = mergedByEmail.get(row.row.manager_email);
    if (!manager) {
      addError(row, "manager_email", "This manager is not in Neander Employee Directory & Leave or the file");
    } else if (manager.role !== "manager" && manager.role !== "hr_admin") {
      addError(row, "manager_email", "A manager must have the manager or HR admin role");
    } else if (manager.status === "deactivated" && byEmail.get(row.row.email)?.managerId !== manager.id) {
      addError(row, "manager_email", "A deactivated person cannot be a manager");
    }
  }
}

function checkManagerLoops(rows: InternalRow[], merged: Map<string, ExistingStaff>) {
  for (const row of rows) {
    if (row.action === "error" || !row.row) continue;
    const id = row.targetStaffId ?? `new:${row.rowNumber}`;
    const seen = new Set<string>();
    let current = merged.get(id)?.managerId ?? null;
    while (current && !seen.has(current)) {
      if (current === id) {
        addError(row, "manager_email", "This would create a management loop");
        break;
      }
      seen.add(current);
      current = merged.get(current)?.managerId ?? null;
    }
  }
}

function classifyRows(rows: InternalRow[], byEmail: Map<string, ExistingStaff>, staff: ExistingStaff[]) {
  for (const row of rows) {
    if (row.action === "error" || !row.row) continue;
    const existing = byEmail.get(row.row.email);
    if (existing) classify(row, existing, staff);
  }
}

function checkHrAdminFloor(rows: InternalRow[], staff: ExistingStaff[]) {
  const remainingHrAdmins = new Set(
    staff.filter((person) => person.role === "hr_admin" && person.status === "active").map((person) => person.id),
  );
  for (const row of rows) {
    if (row.action !== "error" && row.targetStaffId && row.row?.role !== "hr_admin") remainingHrAdmins.delete(row.targetStaffId);
  }
  if (remainingHrAdmins.size > 0) return;
  for (const row of rows) {
    if (row.action !== "error") addError(row, "role", "There must always be at least one active HR admin");
  }
}

function managerEmailFor(person: ExistingStaff, staff: ExistingStaff[]) {
  const manager = staff.find((candidate) => candidate.id === person.managerId);
  return manager ? lower(manager.email) : null;
}

function classify(row: InternalRow, existing: ExistingStaff, staff: ExistingStaff[]) {
  if (!row.row) return;
  const diff: Record<string, { from: unknown; to: unknown }> = {};
  if (existing.name !== row.row.full_name) diff.full_name = { from: existing.name, to: row.row.full_name };
  if ((existing.jobTitle ?? null) !== (row.row.job_title ?? null)) diff.job_title = { from: existing.jobTitle, to: row.row.job_title };
  if ((existing.departmentName ?? null) !== (row.row.department ?? null)) diff.department = { from: existing.departmentName, to: row.row.department };
  if (existing.role !== row.row.role) diff.role = { from: existing.role, to: row.row.role };
  if (managerEmailFor(existing, staff) !== row.row.manager_email) {
    diff.manager_email = { from: managerEmailFor(existing, staff), to: row.row.manager_email };
  }
  if (filled(row.values.annual_allowance) && existing.annualAllowance !== undefined && existing.annualAllowance !== row.row.annual_allowance) {
    diff.annual_allowance = { from: existing.annualAllowance, to: row.row.annual_allowance };
  }
  if (filled(row.values.opening_balance) && existing.openingBalance !== undefined && existing.openingBalance !== row.row.opening_balance) {
    diff.opening_balance = { from: existing.openingBalance, to: row.row.opening_balance };
  }
  row.action = Object.keys(diff).length === 0 ? "unchanged" : "update";
  row.diff = diff;
}

/** Nobody is added to an archived department; the people in it may stay. */
function checkArchivedDepartments(rows: InternalRow[], archived: ReadonlySet<string>, byEmail: Map<string, ExistingStaff>) {
  for (const row of rows) {
    const department = lower(row.row?.department);
    if (row.action === "error" || !department || !archived.has(department)) continue;
    if (lower(byEmail.get(row.row!.email)?.departmentName) !== department) addError(row, "department", "This department is archived. Restore it or choose another one");
  }
}

/** `archived` holds the names of archived departments, in lower case. */
export function validateImportRows(rows: ImportRowInput[], staff: ExistingStaff[], archived: ReadonlySet<string> = new Set()): ValidatedImportRow[] {
  const validated = parsedRows(rows);
  checkDuplicateEmails(validated);
  const { byEmail, byId } = mergedStaff(staff, validated);
  checkManagerRoles(validated, byId, byEmail);
  checkManagerLoops(validated, byId);
  checkHrAdminFloor(validated, staff);
  checkArchivedDepartments(validated, archived, byEmail);
  classifyRows(validated, byEmail, staff);
  return validated.map(({ rowNumber, row, action, targetStaffId, diff, errors }) =>
    action === "error"
      ? { rowNumber, action, row, errors: errors ?? [] }
      : { rowNumber, action, row: row!, targetStaffId, diff },
  );
}

export function importCounts(rows: ValidatedImportRow[]) {
  return rows.reduce<Record<ValidatedImportRow["action"], number>>(
    (counts, row) => ({ ...counts, [row.action]: counts[row.action] + 1 }),
    { create: 0, update: 0, unchanged: 0, error: 0 },
  );
}
