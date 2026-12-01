import "server-only";
import { and, eq, ne, sql } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { staff, user } from "@/lib/db/schema";
import type { Tx } from "@/lib/db/tx";

export type Executor = Tx | Database;

export type Approver = { kind: "manager"; userId: string } | { kind: "hr_fallback" };

/**
 * Who decides this person's leave, resolved when needed and never stored:
 * 1. their manager, when that person is active and is not the requester;
 * 2. otherwise any active HR admin other than the requester;
 * 3. otherwise nobody (null).
 */
export async function resolveApprover(executor: Executor, employeeId: string): Promise<Approver | null> {
  const [row] = await executor
    .select({ managerId: staff.managerId })
    .from(staff)
    .where(eq(staff.userId, employeeId))
    .limit(1);
  if (row?.managerId && row.managerId !== employeeId) {
    const [manager] = await executor
      .select({ id: staff.userId })
      .from(staff)
      .where(and(eq(staff.userId, row.managerId), eq(staff.status, "active")))
      .limit(1);
    if (manager) return { kind: "manager", userId: manager.id };
  }
  const [hr] = await executor
    .select({ id: user.id })
    .from(user)
    .innerJoin(staff, eq(staff.userId, user.id))
    .where(and(eq(user.role, "hr_admin"), eq(staff.status, "active"), ne(user.id, employeeId)))
    .limit(1);
  return hr ? { kind: "hr_fallback" } : null;
}

/** The shape `policies.decide` expects. */
export function decideContext(employeeId: string, approver: Approver | null) {
  return {
    employeeId,
    approverKind: approver?.kind === "manager" ? ("manager" as const) : ("hr" as const),
    approverId: approver?.kind === "manager" ? approver.userId : null,
  };
}

/** Takes the company-wide holiday lock. Holiday edits take it exclusively, request writes shared. */
export async function lockHolidays(tx: Tx, mode: "shared" | "exclusive"): Promise<void> {
  await tx.execute(mode === "shared" ? sql`SELECT pg_advisory_xact_lock_shared(7007001)` : sql`SELECT pg_advisory_xact_lock(7007001)`);
}
