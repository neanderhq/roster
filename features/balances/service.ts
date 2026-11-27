import "server-only";
import { and, asc, eq, inArray, notExists, sql } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import type { Viewer } from "@/lib/authz/viewer";
import { lockEntitlement, withTransaction, type Tx } from "@/lib/db/tx";
import { balanceAdjustments, leaveEntitlements, staff } from "@/lib/db/schema";
import { DomainError } from "@/lib/errors";
import { requireHr, validationError } from "@/lib/service-helpers";
import { addAdjustmentSchema, applyDefaultAllowanceSchema, setEntitlementSchema } from "./schema";

const NEGATIVE = "Cancel or adjust leave first";

/** Test-only: runs after the balance is read under the lock, to line up two writers. */
let afterBalanceRead: (() => Promise<void>) | null = null;
export function setAfterBalanceRead(hook: (() => Promise<void>) | null): void {
  if (process.env.NODE_ENV !== "test") throw new Error("setAfterBalanceRead() is only allowed when NODE_ENV is 'test'");
  afterBalanceRead = hook;
}

async function requireStaff(tx: Tx, staffId: string): Promise<void> {
  const [row] = await tx.select({ id: staff.userId }).from(staff).where(eq(staff.userId, staffId)).limit(1);
  if (!row) throw new DomainError("NOT_FOUND", "Not found");
}

/**
 * Sets one person's allowance and opening balance for a year (version-checked). Refuses a
 * change that would leave a negative balance, unless it does not make the balance worse.
 * `checkVersion: false` is for the CSV import, where the reviewed preview is the change.
 */
export async function setEntitlementIn(
  tx: Tx,
  actor: Viewer,
  input: { staffId: string; year: number; version?: number; annualAllowance?: number; openingBalance?: number },
): Promise<{ version: number; available: number }> {
  await requireStaff(tx, input.staffId);
  const locked = await lockEntitlement(tx, input.staffId, input.year);
  if (input.version !== undefined && locked.version !== input.version) {
    throw new DomainError("STALE", "Someone else changed this allowance", undefined, {
      current: { annualAllowance: locked.allowance, openingBalance: locked.opening, version: locked.version },
    });
  }
  // A figure left out keeps its current value (the CSV import may carry only one of them).
  const annualAllowance = input.annualAllowance ?? locked.allowance;
  const openingBalance = input.openingBalance ?? locked.opening;
  const available = locked.available + (annualAllowance - locked.allowance) + (openingBalance - locked.opening);
  if (available < 0 && available < locked.available) {
    throw new DomainError("NEGATIVE_BALANCE", NEGATIVE, { annualAllowance: [NEGATIVE] }, { available: locked.available, wouldBe: available });
  }
  await tx
    .update(leaveEntitlements)
    .set({ annualAllowance, openingBalance, version: sql`${leaveEntitlements.version} + 1` })
    .where(and(eq(leaveEntitlements.staffId, input.staffId), eq(leaveEntitlements.year, input.year)));
  await writeAudit(tx, {
    actorId: actor.userId,
    action: "balance.entitlement_changed",
    entityType: "leave_entitlement",
    entityId: `${input.staffId}:${input.year}`,
    before: { annualAllowance: locked.allowance, openingBalance: locked.opening, available: locked.available },
    after: { annualAllowance, openingBalance, available },
  });
  return { version: locked.version + 1, available };
}

export async function setEntitlement(actor: Viewer, rawInput: unknown): Promise<{ version: number; available: number }> {
  requireHr(actor);
  const parsed = setEntitlementSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  return withTransaction((tx) => setEntitlementIn(tx, actor, parsed.data));
}

/** Creates the default entitlement for every active or invited person who has none for `year`. */
export async function applyDefaultAllowance(actor: Viewer, rawInput: unknown): Promise<{ created: number }> {
  requireHr(actor);
  const parsed = applyDefaultAllowanceSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const { year } = parsed.data;
  return withTransaction(async (tx) => {
    const missing = await tx
      .select({ id: staff.userId })
      .from(staff)
      .where(
        and(
          inArray(staff.status, ["active", "invited"]),
          notExists(
            tx
              .select({ one: sql`1` })
              .from(leaveEntitlements)
              .where(and(eq(leaveEntitlements.staffId, staff.userId), eq(leaveEntitlements.year, year))),
          ),
        ),
      )
      .orderBy(asc(staff.userId));
    // Ascending staff_id, so two of these running together lock in the same order.
    for (const person of missing) await lockEntitlement(tx, person.id, year);
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "balance.default_applied",
      entityType: "leave_entitlement",
      entityId: String(year),
      after: { year, created: missing.length },
    });
    return { created: missing.length };
  });
}

/** Adds an append-only adjustment. Refuses one that would take the balance below zero. */
export async function addAdjustment(actor: Viewer, rawInput: unknown): Promise<{ id: string; available: number }> {
  requireHr(actor);
  const parsed = addAdjustmentSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const input = parsed.data;
  return withTransaction(async (tx) => {
    await requireStaff(tx, input.staffId);
    const locked = await lockEntitlement(tx, input.staffId, input.year);
    if (afterBalanceRead) await afterBalanceRead();
    const available = locked.available + input.deltaDays;
    if (available < 0) {
      throw new DomainError("NEGATIVE_BALANCE", NEGATIVE, { deltaDays: [NEGATIVE] }, { available: locked.available, wouldBe: available });
    }
    const [row] = await tx
      .insert(balanceAdjustments)
      .values({ staffId: input.staffId, year: input.year, deltaDays: input.deltaDays, reason: input.reason, actorId: actor.userId })
      .returning({ id: balanceAdjustments.id });
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "balance.adjusted",
      entityType: "balance_adjustment",
      entityId: row!.id,
      before: { available: locked.available },
      after: { available, deltaDays: input.deltaDays, reason: input.reason, staffId: input.staffId, year: input.year },
    });
    return { id: row!.id, available };
  });
}
