import "server-only";
import { eq, sql } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import { getClock } from "@/lib/clock";
import type { Viewer } from "@/lib/authz/viewer";
import { withTransaction } from "@/lib/db/tx";
import { companySettings } from "@/lib/db/schema";
import { DomainError, mapPgError } from "@/lib/errors";
import { requireHr, validationError } from "@/lib/service-helpers";
import { updateSettingsSchema } from "./schema";

/**
 * Saves the company settings with a version check. The database trigger rejects a fallback
 * approver who is not an active HR admin (mapped to FALLBACK_APPROVER).
 */
export async function updateSettings(actor: Viewer, rawInput: unknown): Promise<{ version: number }> {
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
    try {
      await tx
        .update(companySettings)
        .set({
          companyName: input.companyName,
          timezone: input.timezone,
          defaultAnnualAllowance: input.defaultAnnualAllowance,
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
      },
    });
    return { version: current.version + 1 };
  });
}
