import "server-only";
import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import { getClock } from "@/lib/clock";
import type { Viewer } from "@/lib/authz/viewer";
import { changeDefault, defaultFor } from "@/lib/allowance";
import { today } from "@/lib/dates/today";
import { withTransaction, type Tx } from "@/lib/db/tx";
import { companyLogo, companySettings } from "@/lib/db/schema";
import { DomainError, mapPgError } from "@/lib/errors";
import { requireHr, validationError } from "@/lib/service-helpers";
import { isLogo } from "./logo";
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
          carryOverLimit: current.carryOverLimit,
          fallbackApproverId: current.fallbackApproverId,
          version: current.version,
        },
      });
    }
    const carryOverLimit = input.carryOverLimit ?? current.carryOverLimit;
    const thisYear = Number(today(current.timezone).slice(0, 4));
    const from = input.defaultFrom === "this" ? thisYear : thisYear + 1;
    // The same number is still a change when a different one was due to end later.
    const changes = input.defaultAnnualAllowance !== current.defaultAnnualAllowance || current.allowanceHistory.some((entry) => entry.before > from);
    const next = changes ? changeDefault(current, input.defaultAnnualAllowance, from) : current;
    let kept = 0;
    if (changes && input.defaultFrom === "next") {
      const saved = await tx.execute(sql`
        INSERT INTO leave_entitlements (staff_id, year, annual_allowance, opening_balance)
        SELECT user_id, ${thisYear}::int, part_year_allowance(${defaultFor(current, thisYear)}::int, ${thisYear}::int, start_date), 0 FROM staff WHERE status IN ('active', 'invited') ORDER BY user_id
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
          carryOverLimit,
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
        carryOverLimit: current.carryOverLimit,
        fallbackApproverId: current.fallbackApproverId,
      },
      after: {
        companyName: input.companyName,
        timezone: input.timezone,
        defaultAnnualAllowance: input.defaultAnnualAllowance,
        carryOverLimit,
        fallbackApproverId: input.fallbackApproverId,
        ...(changes ? { defaultCountsFrom: from, peopleWithDefault: people, peopleKeepingThisYear: kept } : {}),
      },
    });
    return { version: current.version + 1, allowance: changes ? { days: input.defaultAnnualAllowance, from, people } : null };
  });
}

/** Saves the company logo over the one before it. Returns its version, which is part of its address. */
export async function saveLogo(actor: Viewer, base64: string): Promise<{ version: string }> {
  requireHr(actor);
  const image = Buffer.from(base64, "base64");
  if (!isLogo(image)) throw new DomainError("INVALID", "This picture cannot be used as a logo. Choose another one.");
  const version = createHash("sha256").update(image).digest("hex").slice(0, 16);
  return withTransaction(async (tx) => {
    const [before] = await tx.select({ version: companyLogo.version }).from(companyLogo).limit(1);
    if (before?.version === version) return { version };
    const row = { image, version, updatedAt: getClock().now().toISOString() };
    await tx.insert(companyLogo).values({ id: 1, ...row }).onConflictDoUpdate({ target: companyLogo.id, set: row });
    await writeAudit(tx, { actorId: actor.userId, action: "settings.logo_saved", entityType: "company_settings", entityId: "1", before: before ? { logo: before.version } : undefined, after: { logo: version } });
    return { version };
  });
}

export async function removeLogo(actor: Viewer): Promise<void> {
  requireHr(actor);
  await withTransaction(async (tx) => {
    const [before] = await tx.delete(companyLogo).returning({ version: companyLogo.version });
    if (before) await writeAudit(tx, { actorId: actor.userId, action: "settings.logo_removed", entityType: "company_settings", entityId: "1", before: { logo: before.version } });
  });
}
