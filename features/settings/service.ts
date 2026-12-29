import "server-only";
import { eq, sql } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import { getClock } from "@/lib/clock";
import type { Viewer } from "@/lib/authz/viewer";
import { changeDefault, defaultFor } from "@/lib/allowance";
import { today } from "@/lib/dates/today";
import { withTransaction, type Tx } from "@/lib/db/tx";
import { companySettings } from "@/lib/db/schema";
import { DomainError, mapPgError } from "@/lib/errors";
import { requireHr, validationError } from "@/lib/service-helpers";
import { updateSettingsSchema } from "./schema";

export type SavedSettings = {
  version: number;
  /** Set when the default changed: from which year, and how many people have no allowance of their own there. */
  allowance: { days: number; from: number; people: number } | null;
};

/** People who count with the company default in this year. */
async function withoutOwn(tx: Tx, year: number): Promise<number> {
  const result = await tx.execute(sql`
    SELECT count(*)::int AS people FROM staff s
    WHERE s.status IN ('active', 'invited') AND NOT EXISTS (SELECT 1 FROM leave_entitlements e WHERE e.staff_id = s.user_id AND e.year = ${year})
  `);
  return (result.rows[0] as { people: number }).people;
}

/**
 * Saves the company settings with a version check. The database trigger rejects a fallback
 * approver who is not an active HR admin (mapped to FALLBACK_APPROVER).
 * A changed default counts from this leave year or the next. Before a change for next year,
 * everyone without an allowance of their own gets this year's default saved, so nobody moves.
 */
export async function updateSettings(actor: Viewer, rawInput: unknown): Promise<SavedSettings> {
  requireHr(actor);
  const parsed = updateSettingsSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const input = parsed.data;

  return withTransaction(async (tx) => {
    const [current] = await tx.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1).for("update");
    if (!current) throw new DomainError("NOT_FOUND", "Not found");
    if (current.version !== input.version) {
      throw new DomainError("STALE", "Someone else changed the settings", undefined, {
        current: {
          companyName: current.companyName,
          timezone: current.timezone,
          defaultAnnualAllowance: current.defaultAnnualAllowance,
          fallbackApproverId: current.fallbackApproverId,
          version: current.version,
        },
      });
    }
    const thisYear = Number(today(current.timezone).slice(0, 4));
    const from = input.defaultFrom === "this" ? thisYear : thisYear + 1;
    // The same number is still a change when a different one was due to end later.
    const changes = input.defaultAnnualAllowance !== current.defaultAnnualAllowance || current.allowanceHistory.some((entry) => entry.before > from);
    const next = changes ? changeDefault(current, input.defaultAnnualAllowance, from) : current;
    let kept = 0;
    if (changes && input.defaultFrom === "next") {
      const saved = await tx.execute(sql`
        INSERT INTO leave_entitlements (staff_id, year, annual_allowance, opening_balance)
        SELECT user_id, ${thisYear}::int, ${defaultFor(current, thisYear)}::int, 0 FROM staff WHERE status IN ('active', 'invited') ORDER BY user_id
        ON CONFLICT DO NOTHING
      `);
      kept = saved.rowCount ?? 0;
    }
    const people = changes ? await withoutOwn(tx, from) : 0;
    try {
      await tx
        .update(companySettings)
        .set({
          companyName: input.companyName,
          timezone: input.timezone,
          defaultAnnualAllowance: next.defaultAnnualAllowance,
          allowanceHistory: next.allowanceHistory,
          fallbackApproverId: input.fallbackApproverId,
          version: sql`${companySettings.version} + 1`,
          updatedAt: getClock().now().toISOString(),
        })
        .where(eq(companySettings.id, 1));
    } catch (error) {
      const mapped = mapPgError(error);
      if (mapped?.code === "FALLBACK_APPROVER") {
        throw new DomainError("FALLBACK_APPROVER", mapped.message, { fallbackApproverId: [mapped.message] });
      }
      throw error;
    }
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "settings.updated",
      entityType: "company_settings",
      entityId: "1",
      before: {
        companyName: current.companyName,
        timezone: current.timezone,
        defaultAnnualAllowance: current.defaultAnnualAllowance,
        fallbackApproverId: current.fallbackApproverId,
      },
      after: {
        companyName: input.companyName,
        timezone: input.timezone,
        defaultAnnualAllowance: input.defaultAnnualAllowance,
        fallbackApproverId: input.fallbackApproverId,
        ...(changes ? { defaultCountsFrom: from, peopleWithDefault: people, peopleKeepingThisYear: kept } : {}),
      },
    });
    return { version: current.version + 1, allowance: changes ? { days: input.defaultAnnualAllowance, from, people } : null };
  });
}
