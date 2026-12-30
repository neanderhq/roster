import "server-only";
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import type { Viewer } from "@/lib/authz/viewer";
import { db } from "@/lib/db/client";
import { companySettings, leaveEntitlements } from "@/lib/db/schema";
import { lockEntitlement, withTransaction, type Tx } from "@/lib/db/tx";
import { DomainError } from "@/lib/errors";
import { requireHr, validationError } from "@/lib/service-helpers";
import { companyToday } from "@/features/leave/core";
import { firstLeaveYear } from "./queries";
import { applyCarryOverSchema, previewCarryOverSchema } from "./schema";

/**
 * What carrying over does to one person:
 * `change` sets a new number, `same` has it already, `hand` keeps the opening balance HR typed in,
 * `spent` keeps an earlier number, because fewer days would leave the new year below zero.
 */
export type CarryOverRow = { staffId: string; name: string; left: number; days: number; before: number; lost: number; outcome: "change" | "same" | "hand" | "spent" };
export type CarryOverPlan = { from: number; to: number; limit: number; /** The year still runs, so what is left can change. */ running: boolean; /** The allowance most people have in the new year. */ allowance: number; rows: CarryOverRow[]; /** Names this exact plan. Applying another one is refused. */ stamp: string };

/** The years that can be carried over: last year into this one, and this year into the next. */
export async function carryOverYears(currentYear: number): Promise<number[]> {
  const first = (await firstLeaveYear()) ?? currentYear;
  return [currentYear - 1, currentYear].filter((year) => year >= first);
}

/** Whether `from` still runs. Refuses a year that cannot be carried over. */
async function isRunning(from: number): Promise<boolean> {
  const currentYear = Number((await companyToday(db())).slice(0, 4));
  if (!(await carryOverYears(currentYear)).includes(from)) throw new DomainError("INVALID", "Choose this year or last year", { from: ["Choose this year or last year"] });
  return from === currentYear;
}

async function plan(tx: Tx, from: number, running: boolean): Promise<CarryOverPlan> {
  const to = from + 1;
  const [settings] = await tx.select({ limit: companySettings.carryOverLimit }).from(companySettings).where(eq(companySettings.id, 1)).for("share");
  const limit = settings!.limit;
  const found = await tx.execute<{ id: string; name: string; left: number; opening: number; carried: number | null; next: number; allowance: number }>(sql`
    SELECT s.user_id AS id, u.name,
           COALESCE(old.available, part_year_allowance(default_allowance(c.allowance_history, c.default_annual_allowance, ${from}::int), ${from}::int, s.start_date)) AS left,
           COALESCE(e.opening_balance, 0) AS opening, e.carried_over AS carried,
           COALESCE(new.available, part_year_allowance(default_allowance(c.allowance_history, c.default_annual_allowance, ${to}::int), ${to}::int, s.start_date)) AS next,
           default_allowance(c.allowance_history, c.default_annual_allowance, ${to}::int) AS allowance
    FROM staff s
    JOIN "user" u ON u.id = s.user_id
    CROSS JOIN company_settings c
    LEFT JOIN v_balance_summary old ON old.staff_id = s.user_id AND old.year = ${from}
    LEFT JOIN v_balance_summary new ON new.staff_id = s.user_id AND new.year = ${to}
    LEFT JOIN leave_entitlements e ON e.staff_id = s.user_id AND e.year = ${to}
    WHERE c.id = 1 AND s.status IN ('active', 'invited')
    ORDER BY u.name, s.user_id
  `);
  const rows = found.rows.map((row): CarryOverRow => {
    const left = Math.max(0, Number(row.left));
    const days = Math.min(limit, left);
    const before = Number(row.carried ?? 0);
    const change = days - before;
    const outcome = row.carried === null && Number(row.opening) !== 0 ? "hand" : change === 0 ? "same" : change < 0 && Number(row.next) + change < 0 ? "spent" : "change";
    return { staffId: row.id, name: row.name, left, days, before, lost: left - days, outcome };
  });
  const stamp = createHash("sha256").update(JSON.stringify([from, limit, rows])).digest("hex");
  return { from, to, limit, running, allowance: Number(found.rows[0]?.allowance ?? 0), rows, stamp };
}

/** What carrying over would do now. Changes nothing. */
export async function previewCarryOver(actor: Viewer, rawInput: unknown): Promise<CarryOverPlan> {
  requireHr(actor);
  const parsed = previewCarryOverSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const running = await isRunning(parsed.data.from);
  return withTransaction((tx) => plan(tx, parsed.data.from, running));
}

/**
 * Moves unused days into the next year's opening balance, up to the limit from Settings. Running it
 * again corrects the numbers it set before, and only those. Refused when anything changed since the preview.
 */
export async function applyCarryOver(actor: Viewer, rawInput: unknown): Promise<{ people: number }> {
  requireHr(actor);
  const parsed = applyCarryOverSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const { from, stamp } = parsed.data;
  const running = await isRunning(from);
  return withTransaction(async (tx) => {
    // The order every other writer uses, so two changes cannot deadlock.
    await tx.execute(sql`SELECT 1 FROM leave_entitlements WHERE year IN (${from}::int, ${from + 1}::int) ORDER BY staff_id, year FOR UPDATE`);
    const current = await plan(tx, from, running);
    if (current.stamp !== stamp) throw new DomainError("STALE", "Balances changed since you opened this. Check the new numbers");
    const changes = current.rows.filter((row) => row.outcome === "change").sort((a, b) => (a.staffId < b.staffId ? -1 : 1));
    for (const { staffId, days, before } of changes) {
      const locked = await lockEntitlement(tx, staffId, current.to);
      const opening = locked.opening + days - before;
      await tx
        .update(leaveEntitlements)
        .set({ openingBalance: opening, carriedOver: days, version: sql`${leaveEntitlements.version} + 1` })
        .where(and(eq(leaveEntitlements.staffId, staffId), eq(leaveEntitlements.year, current.to)));
      await writeAudit(tx, {
        actorId: actor.userId,
        action: "balance.carried_over",
        entityType: "leave_entitlement",
        entityId: `${staffId}:${current.to}`,
        before: { openingBalance: locked.opening, carriedOver: before },
        after: { openingBalance: opening, carriedOver: days, from },
      });
    }
    return { people: changes.length };
  });
}
