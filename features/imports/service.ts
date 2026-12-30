import "server-only";
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { getClock } from "@/lib/clock";
import { withTransaction, type Tx } from "@/lib/db/tx";
import { db } from "@/lib/db/client";
import { companySettings, leaveEntitlements, departments, importBatches, importRows, staff, user } from "@/lib/db/schema";
import { drainAfterCommit } from "@/lib/email/outbox";
import { DomainError, mapPgError } from "@/lib/errors";
import type { Viewer } from "@/lib/authz/viewer";
import { createInvite, requireOpenDepartment } from "@/features/staff/service";
import { companyDefault } from "@/features/settings/queries";
import { setEntitlementIn } from "@/features/balances/service";
import { today } from "@/lib/dates/today";
import {
  applyImportSchema,
  cancelImportSchema,
  importRowSchema,
  uploadImportSchema,
  type ExistingStaff,
  type ImportRow,
} from "./schema";
import { parseImportFile } from "./parse";
import { importCounts, keepMissing, validateImportRows, type ValidatedImportRow } from "./validate";

export { importCounts };
export type { ValidatedImportRow };

function requireHr(actor: Viewer): void {
  if (actor.role !== "hr_admin") throw new DomainError("FORBIDDEN", "You cannot do that");
}

function validationError(error: z.ZodError): DomainError {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) (fieldErrors[String(issue.path[0] ?? "form")] ??= []).push(issue.message);
  return new DomainError("INVALID", "Check the highlighted fields", fieldErrors);
}

// ---------------------------------------------------------------------------------------
// Existing staff, for cross-row validation
// ---------------------------------------------------------------------------------------

async function existingStaffRows(executor: { select: Tx["select"] } | { select: ReturnType<typeof db>["select"] }) {
  return (executor as ReturnType<typeof db>)
    .select({
      id: staff.userId,
      email: user.email,
      name: user.name,
      jobTitle: staff.jobTitle,
      departmentName: departments.name,
      managerId: staff.managerId,
      role: user.role,
      status: staff.status,
    })
    .from(staff)
    .innerJoin(user, eq(user.id, staff.userId))
    .leftJoin(departments, eq(departments.id, staff.departmentId));
}

/** Allowances in a file belong to the current leave year. */
const importYear = (timezone: string | undefined) => Number(today(timezone ?? "UTC").slice(0, 4));

/** All staff, shaped for cross-row validation. Callers have already authorized the viewer. */
export async function loadExistingStaffForImport(): Promise<ExistingStaff[]> {
  const [rows, [settings]] = await Promise.all([
    existingStaffRows(db()),
    db().select({ timezone: companySettings.timezone }).from(companySettings).limit(1),
  ]);
  const fallback = await companyDefault(importYear(settings?.timezone));
  const balances = await db()
    .select({ staffId: leaveEntitlements.staffId, allowance: leaveEntitlements.annualAllowance, opening: leaveEntitlements.openingBalance })
    .from(leaveEntitlements)
    .where(eq(leaveEntitlements.year, importYear(settings?.timezone)));
  const byStaff = new Map(balances.map((row) => [row.staffId, row]));
  return rows.map((row) => ({
    ...row,
    role: row.role as ExistingStaff["role"],
    annualAllowance: byStaff.get(row.id)?.allowance ?? fallback,
    openingBalance: byStaff.get(row.id)?.opening ?? 0,
  }));
}

// ---------------------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------------------

export type ImportFileInput = z.infer<typeof uploadImportSchema>;

export type ImportPreview = {
  batchId: string;
  counts: ReturnType<typeof importCounts>;
  rows: ValidatedImportRow[];
};

/**
 * Parses and validates the file, then stores the batch and its rows as the exact
 * preview the caller saw. Cancels the actor's previous `previewed` batch, if any.
 * Nothing other than the batch and its rows is written.
 */
export async function createPreview(actor: Viewer, file: ImportFileInput): Promise<ImportPreview> {
  requireHr(actor);
  const input = uploadImportSchema.parse(file);
  const parsed = parseImportFile({ name: input.filename, size: new TextEncoder().encode(input.content).length, text: input.content });
  if (!parsed.ok) {
    const fieldErrors: Record<string, string[]> = {};
    for (const error of parsed.errors) (fieldErrors[error.field] ??= []).push(error.message);
    throw new DomainError("INVALID", parsed.errors[0]!.message, fieldErrors);
  }

  const staffList = await loadExistingStaffForImport();
  const inputRows = keepMissing(parsed.rows, staffList);
  const archived = await db().select({ name: departments.name }).from(departments).where(isNotNull(departments.archivedAt));
  const rows = validateImportRows(inputRows, staffList, new Set(archived.map((department) => department.name.toLowerCase())));
  const counts = importCounts(rows);
  const rawByRow = new Map(inputRows.map((row) => [row.rowNumber, row.values]));

  const batchId = await withTransaction(async (tx) => {
    const now = getClock().now().toISOString();
    await tx
      .update(importBatches)
      .set({ status: "cancelled", cancelledAt: now })
      .where(and(eq(importBatches.uploadedBy, actor.userId), eq(importBatches.status, "previewed")));

    const [batch] = await tx
      .insert(importBatches)
      .values({ uploadedBy: actor.userId, filename: input.filename, status: "previewed", counts })
      .returning({ id: importBatches.id });

    if (rows.length > 0) {
      await tx.insert(importRows).values(
        rows.map((row) => ({
          batchId: batch!.id,
          rowNumber: row.rowNumber,
          raw: rawByRow.get(row.rowNumber) ?? {},
          action: row.action,
          errors: row.action === "error" ? row.errors : null,
          targetStaffId: "targetStaffId" in row ? (row.targetStaffId ?? null) : null,
        })),
      );
    }
    return batch!.id;
  });

  return { batchId, counts, rows };
}

// ---------------------------------------------------------------------------------------
// Apply
// ---------------------------------------------------------------------------------------

type StoredRow = {
  rowNumber: number;
  raw: unknown;
  action: "create" | "update" | "unchanged" | "error";
  targetStaffId: string | null;
};

export type ApplyBatchResult = { batchId: string; counts: ReturnType<typeof importCounts> };

function explainImportError(error: unknown, name: string, field: "manager_email" | "role"): never {
  const mapped = mapPgError(error);
  if (!mapped) throw error;
  const messages: Partial<Record<string, string>> = {
    MANAGER_LOOP: `This would make ${name} manage someone who manages ${name}.`,
    MANAGER_ROLE: "A manager must have the manager or HR admin role",
    LAST_HR_ADMIN: "There must always be at least one active HR admin",
    HAS_REPORTS: `Move ${name}'s direct reports to another manager first`,
    FALLBACK_APPROVER: "The fallback approver must be an active HR admin",
  };
  throw new DomainError(mapped.code, messages[mapped.code] ?? mapped.message, { [field]: [mapped.message] });
}

/**
 * Applies a previewed batch: creates new people (through the invitation-insert path,
 * status `invited`) and updates changed people, with no version check (the preview is
 * the reviewed change). One audit row per changed person, plus a summary row, then the
 * batch is marked `applied`. Allowance and opening-balance columns are stored but not
 * applied here; Phase 6 extends this to write entitlements.
 */
export async function applyBatch(actor: Viewer, rawInput: unknown): Promise<ApplyBatchResult> {
  requireHr(actor);
  const parsed = applyImportSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const { batchId, sendInvites } = parsed.data;

  const emailIds: Array<string | null> = [];
  const outcome = await withTransaction(async (tx) => {
    const [batch] = await tx
      .select()
      .from(importBatches)
      .where(eq(importBatches.id, batchId))
      .limit(1)
      .for("update");
    if (!batch || batch.uploadedBy !== actor.userId || batch.status !== "previewed") {
      throw new DomainError("NOT_FOUND", "Not found");
    }

    const storedRows = (await tx
      .select({ rowNumber: importRows.rowNumber, raw: importRows.raw, action: importRows.action, targetStaffId: importRows.targetStaffId })
      .from(importRows)
      .where(eq(importRows.batchId, batchId))
      .orderBy(asc(importRows.rowNumber))) as StoredRow[];

    if (storedRows.some((row) => row.action === "error")) {
      throw new DomainError("INVALID", "Fix the errors before applying");
    }

    try {
      const actionable = storedRows
        .filter((row) => row.action === "create" || row.action === "update")
        .map((row) => {
          const result = importRowSchema.safeParse(row.raw);
          if (!result.success) throw new DomainError("INVALID", "This import batch could not be re-read");
          return { ...row, data: result.data };
        });

      const departmentIdByName = await resolveDepartments(
        tx,
        [...new Set(actionable.map((row) => row.data.department).filter((name): name is string => Boolean(name)))],
      );

      const existing = await existingStaffRows(tx);
      const idByEmail = new Map(existing.map((person) => [person.email, person.id]));

      const now = getClock().now();

      for (const row of actionable) {
        if (row.action !== "create") continue;
        const data = row.data;
        const departmentId = data.department ? (departmentIdByName.get(data.department.toLowerCase()) ?? null) : null;
        const departmentInput = departmentId ?? undefined;
        const { staffId, emailId } = await createInvite(
          tx,
          actor,
          { name: data.full_name, email: data.email, role: data.role, departmentId: departmentInput, jobTitle: data.job_title },
          { sendEmail: sendInvites, audit: false },
        ).catch((error: unknown) => explainImportError(error, data.full_name, "role"));
        idByEmail.set(data.email, staffId);
        emailIds.push(emailId);
        await writeAudit(tx, {
          actorId: actor.userId,
          action: "import.create",
          entityType: "staff",
          entityId: staffId,
          after: { email: data.email, role: data.role, jobTitle: data.job_title ?? null, departmentId, status: "invited" },
        });
      }

      for (const row of actionable) {
        if (row.action !== "update") continue;
        const data = row.data;
        const staffId = row.targetStaffId!;
        const [current] = await tx
          .select({
            name: user.name,
            role: user.role,
            jobTitle: staff.jobTitle,
            departmentId: staff.departmentId,
            managerId: staff.managerId,
          })
          .from(staff)
          .innerJoin(user, eq(user.id, staff.userId))
          .where(eq(staff.userId, staffId))
          .limit(1)
          .for("update", { of: staff });
        if (!current) throw new DomainError("NOT_FOUND", "Not found");

        const departmentId = data.department ? (departmentIdByName.get(data.department.toLowerCase()) ?? null) : null;
        const managerId = data.manager_email ? (idByEmail.get(data.manager_email) ?? null) : null;
        // It may have been archived since the preview.
        if (departmentId !== current.departmentId) await requireOpenDepartment(tx, departmentId);

        try {
          if (current.name !== data.full_name || current.role !== data.role) {
            await tx.update(user).set({ name: data.full_name, role: data.role, updatedAt: now }).where(eq(user.id, staffId));
          }
          await tx
            .update(staff)
            .set({ jobTitle: data.job_title ?? null, departmentId, version: sql`${staff.version} + 1` })
            .where(eq(staff.userId, staffId));
        } catch (error) {
          explainImportError(error, data.full_name, "role");
        }

        await writeAudit(tx, {
          actorId: actor.userId,
          action: "import.update",
          entityType: "staff",
          entityId: staffId,
          before: { name: current.name, role: current.role, jobTitle: current.jobTitle, departmentId: current.departmentId, managerId: current.managerId },
          after: { name: data.full_name, role: data.role, jobTitle: data.job_title ?? null, departmentId, managerId },
        });
      }

      // Managers are assigned last, once every person in the file (new or existing) has a
      // staff row, so a manager who is also being created in this file can be referenced.
      for (const row of actionable) {
        const staffId = row.action === "create" ? idByEmail.get(row.data.email)! : row.targetStaffId!;
        const managerId = row.data.manager_email ? (idByEmail.get(row.data.manager_email) ?? null) : null;
        if (managerId !== null || row.action === "update") {
          try {
            await tx.update(staff).set({ managerId }).where(eq(staff.userId, staffId));
          } catch (error) {
            explainImportError(error, row.data.full_name, "manager_email");
          }
        }
      }

      await applyEntitlements(tx, actor, storedRows, idByEmail);

      await writeAudit(tx, {
        actorId: actor.userId,
        action: "import.applied",
        entityType: "import_batch",
        entityId: batchId,
        after: { counts: batch.counts as Record<string, unknown> },
      });

      await tx.update(importBatches).set({ status: "applied", appliedAt: now.toISOString() }).where(eq(importBatches.id, batchId));
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapPgError(error) ?? error;
    }

    return { batchId, counts: batch.counts as ReturnType<typeof importCounts> };
  });

  await drainAfterCommit(emailIds);
  return outcome;
}

/**
 * Sets the allowance and opening balance for the current leave year (company time zone) for
 * every row whose file carried a value, in ascending staff id order, inside the import
 * transaction and without a version check. A blank cell leaves that figure unchanged.
 */
async function applyEntitlements(
  tx: Tx,
  actor: Viewer,
  storedRows: StoredRow[],
  idByEmail: Map<string, string>,
): Promise<void> {
  const [settings] = await tx.select({ timezone: companySettings.timezone }).from(companySettings).limit(1);
  const year = importYear(settings?.timezone);
  const changes: Array<{ staffId: string; name: string; annualAllowance?: number; openingBalance?: number }> = [];
  for (const row of storedRows) {
    if (row.action === "error") continue;
    const cells = (row.raw ?? {}) as Record<string, unknown>;
    const hasAllowance = String(cells.annual_allowance ?? "").trim() !== "";
    const hasOpening = String(cells.opening_balance ?? "").trim() !== "";
    if (!hasAllowance && !hasOpening) continue;
    const parsed = importRowSchema.safeParse(row.raw);
    if (!parsed.success) throw new DomainError("INVALID", "This import batch could not be re-read");
    const staffId = row.action === "create" ? idByEmail.get(parsed.data.email) : row.targetStaffId;
    if (!staffId) continue;
    changes.push({
      staffId,
      name: parsed.data.full_name,
      annualAllowance: hasAllowance ? parsed.data.annual_allowance : undefined,
      openingBalance: hasOpening ? parsed.data.opening_balance : undefined,
    });
  }
  changes.sort((a, b) => (a.staffId < b.staffId ? -1 : a.staffId > b.staffId ? 1 : 0));
  for (const change of changes) {
    await setEntitlementIn(tx, actor, { staffId: change.staffId, year, annualAllowance: change.annualAllowance, openingBalance: change.openingBalance }).catch(
      (error: unknown) => {
        if (error instanceof DomainError && error.code === "NEGATIVE_BALANCE") {
          throw new DomainError("NEGATIVE_BALANCE", `${change.name}: ${error.message}`, { annual_allowance: [error.message] });
        }
        throw error;
      },
    );
  }
}

/** Finds each distinct department name (case-insensitively), creating any that are missing. */
async function resolveDepartments(tx: Tx, names: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (names.length === 0) return map;
  const found = await tx.select({ id: departments.id, name: departments.name }).from(departments).where(inArray(departments.name, names));
  for (const department of found) map.set(department.name.toLowerCase(), department.id);
  for (const name of names) {
    if (map.has(name.toLowerCase())) continue;
    const [inserted] = await tx.insert(departments).values({ name }).onConflictDoNothing({ target: departments.name }).returning({ id: departments.id, name: departments.name });
    if (inserted) {
      map.set(inserted.name.toLowerCase(), inserted.id);
      continue;
    }
    const [existing] = await tx.select({ id: departments.id, name: departments.name }).from(departments).where(eq(departments.name, name)).limit(1);
    if (existing) map.set(existing.name.toLowerCase(), existing.id);
  }
  return map;
}

// ---------------------------------------------------------------------------------------
// Cancel
// ---------------------------------------------------------------------------------------

export async function cancelBatch(actor: Viewer, rawInput: unknown): Promise<void> {
  requireHr(actor);
  const parsed = cancelImportSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);

  await withTransaction(async (tx) => {
    const [batch] = await tx.select().from(importBatches).where(eq(importBatches.id, parsed.data.batchId)).limit(1).for("update");
    if (!batch || batch.uploadedBy !== actor.userId || batch.status !== "previewed") {
      throw new DomainError("NOT_FOUND", "Not found");
    }
    await tx.update(importBatches).set({ status: "cancelled", cancelledAt: getClock().now().toISOString() }).where(eq(importBatches.id, batch.id));
  });
}

// ---------------------------------------------------------------------------------------
// Cleanup
// ---------------------------------------------------------------------------------------

const RETENTION_DAYS = 30;

/** Deletes import batches (and, by cascade, their rows) 30 days after they were applied or cancelled. */
export async function cleanupImports(): Promise<{ batches: number }> {
  const cutoff = new Date(getClock().now().getTime() - RETENTION_DAYS * 86_400_000).toISOString();
  const result = await db().execute(sql`
    DELETE FROM import_batches
    WHERE status IN ('applied', 'cancelled')
      AND COALESCE(applied_at, cancelled_at) < ${cutoff}::timestamptz
  `);
  return { batches: result.rowCount ?? 0 };
}

export type { ImportRow };
