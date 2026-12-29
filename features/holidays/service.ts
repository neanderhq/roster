import "server-only";
import { eq, inArray, sql } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import type { Viewer } from "@/lib/authz/viewer";
import { db } from "@/lib/db/client";
import { withTransaction, type Tx } from "@/lib/db/tx";
import { holidays } from "@/lib/db/schema";
import type { IsoDate } from "@/lib/dates/iso";
import { DomainError, mapPgError } from "@/lib/errors";
import { requireHr, validationError } from "@/lib/service-helpers";
import { drainAfterCommit } from "@/lib/email/outbox";
import { companyToday } from "@/features/leave/core";
import { holidayImpact, onHolidaysChanged } from "@/features/leave/holiday-hook";
import { parseHolidays, type DayOrder, type HolidayLine, type HolidayLineError } from "./parse";
import { addHolidaySchema, bulkHolidaysSchema, deleteHolidaySchema, importHolidaysSchema, updateHolidaySchema } from "./schema";

/**
 * A holiday change and the recalculation of the requests it affects commit together; the
 * emails that recalculation queued are sent after the commit.
 */
async function withRecalc<T>(actorId: string, fn: (tx: Tx, recalc: (dates: IsoDate[]) => Promise<void>) => Promise<T>): Promise<T> {
  let outbox: string[] = [];
  const result = await withTransaction(async (tx) => {
    outbox = [];
    return fn(tx, async (dates) => {
      outbox.push(...(await onHolidaysChanged(tx, dates, actorId)));
    });
  });
  await drainAfterCommit(outbox);
  return result;
}

const changedMeanwhile = () => new DomainError("CONFLICT", "The holidays changed since you looked. Check the list again.");

const currentYear = async (executor: Tx | ReturnType<typeof db>) => Number((await companyToday(executor)).slice(0, 4));

/** Leave is planned up to next year, so holidays end there too. */
async function checkYear(tx: Tx, date: string) {
  const last = (await currentYear(tx)) + 1;
  if (Number(date.slice(0, 4)) > last) throw new DomainError("INVALID", `Only up to ${last}`, { date: [`Only up to ${last}`] });
}

const duplicateDate = () => new DomainError("DUPLICATE", "There is already a holiday on this date", { date: ["Already a holiday"] });

export async function addHoliday(actor: Viewer, rawInput: unknown): Promise<{ id: string }> {
  requireHr(actor);
  const parsed = addHolidaySchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const { date, name } = parsed.data;
  return withRecalc(actor.userId, async (tx, recalc) => {
    await checkYear(tx, date);
    let id: string;
    try {
      const [row] = await tx.insert(holidays).values({ date, name }).returning({ id: holidays.id });
      id = row!.id;
    } catch (error) {
      if (mapPgError(error)?.code === "DUPLICATE") throw duplicateDate();
      throw error;
    }
    await writeAudit(tx, { actorId: actor.userId, action: "holiday.added", entityType: "holiday", entityId: id, after: { date, name } });
    await recalc([date as IsoDate]);
    return { id };
  });
}

export async function updateHoliday(actor: Viewer, rawInput: unknown): Promise<{ version: number }> {
  requireHr(actor);
  const parsed = updateHolidaySchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const input = parsed.data;
  return withRecalc(actor.userId, async (tx, recalc) => {
    const [current] = await tx.select().from(holidays).where(eq(holidays.id, input.id)).limit(1).for("update");
    if (!current) throw new DomainError("NOT_FOUND", "Not found");
    if (current.version !== input.version) {
      throw new DomainError("STALE", "Someone else changed this holiday", undefined, {
        current: { date: current.date, name: current.name, version: current.version },
      });
    }
    if (input.date !== current.date) await checkYear(tx, input.date);
    try {
      await tx
        .update(holidays)
        .set({ date: input.date, name: input.name, version: sql`${holidays.version} + 1` })
        .where(eq(holidays.id, input.id));
    } catch (error) {
      if (mapPgError(error)?.code === "DUPLICATE") throw duplicateDate();
      throw error;
    }
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "holiday.updated",
      entityType: "holiday",
      entityId: input.id,
      before: { date: current.date, name: current.name },
      after: { date: input.date, name: input.name },
    });
    await recalc([...new Set([current.date, input.date])] as IsoDate[]);
    return { version: current.version + 1 };
  });
}

export async function deleteHoliday(actor: Viewer, rawInput: unknown): Promise<void> {
  requireHr(actor);
  const parsed = deleteHolidaySchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  await withRecalc(actor.userId, async (tx, recalc) => {
    const [current] = await tx.select().from(holidays).where(eq(holidays.id, parsed.data.id)).limit(1).for("update");
    if (!current) throw new DomainError("NOT_FOUND", "Not found");
    await tx.delete(holidays).where(eq(holidays.id, current.id));
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "holiday.deleted",
      entityType: "holiday",
      entityId: current.id,
      before: { date: current.date, name: current.name },
    });
    await recalc([current.date as IsoDate]);
  });
}

export type BulkPreview = {
  added: HolidayLine[];
  /** The date is there already, under another name. */
  renamed: Array<HolidayLine & { from: string }>;
  /** Already there with the same name: skipped. */
  same: number;
  errors: HolidayLineError[];
  /** A date like 03/04/2027 that can be read both ways: ask before anything else. */
  ask: string | null;
  recounted: number;
  withdrawn: number;
};

async function planBulk(executor: Tx | ReturnType<typeof db>, input: { text: string; order?: DayOrder }) {
  const { entries, errors, ask } = parseHolidays(input.text, { order: input.order, lastYear: (await currentYear(executor)) + 1 });
  const existing = entries.length
    ? await executor.select({ id: holidays.id, date: holidays.date, name: holidays.name }).from(holidays).where(inArray(holidays.date, entries.map((entry) => entry.date)))
    : [];
  const known = new Map(existing.map((row) => [row.date, row]));
  const renamed = entries.flatMap((entry) => {
    const row = known.get(entry.date);
    return row && row.name !== entry.name ? [{ ...entry, from: row.name, id: row.id }] : [];
  });
  const added = entries.filter((entry) => !known.has(entry.date));
  return { added, renamed, same: entries.length - added.length - renamed.length, errors, ask };
}

/** Checks a file or a pasted list against the holidays and the leave there is. Writes nothing. */
export async function previewHolidaysBulk(actor: Viewer, rawInput: unknown): Promise<BulkPreview> {
  requireHr(actor);
  const parsed = bulkHolidaysSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const { renamed, ...plan } = await planBulk(db(), parsed.data);
  const impact = await holidayImpact(db(), plan.added.map((entry) => entry.date));
  return { ...plan, renamed: renamed.map(({ line, date, name, from }) => ({ line, date, name, from })), ...impact };
}

/** Saves every line in one transaction, or none of them when any line has a problem. Deletes nothing. */
export async function addHolidaysBulk(actor: Viewer, rawInput: unknown): Promise<{ added: number; renamed: number; year: number }> {
  requireHr(actor);
  const parsed = importHolidaysSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const { expected, ...input } = parsed.data;
  return withRecalc(actor.userId, async (tx, recalc) => {
    const { added, renamed, errors, ask } = await planBulk(tx, input);
    if (ask) throw new DomainError("INVALID", `Say how to read ${ask} first`);
    const first = errors[0];
    if (first) throw new DomainError("INVALID", `Line ${first.line}: ${first.message}`);
    if (added.length !== expected.added || renamed.length !== expected.renamed) throw changedMeanwhile();
    if (added.length + renamed.length === 0) throw new DomainError("INVALID", "There is nothing new to add");
    try {
      if (added.length) await tx.insert(holidays).values(added.map(({ date, name }) => ({ date, name })));
    } catch (error) {
      if (mapPgError(error)?.code === "DUPLICATE") throw changedMeanwhile();
      throw error;
    }
    for (const row of renamed) await tx.update(holidays).set({ name: row.name, version: sql`${holidays.version} + 1` }).where(eq(holidays.id, row.id));
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "holiday.imported",
      entityType: "holiday",
      entityId: "import",
      after: { added: added.length, renamed: renamed.length },
    });
    await recalc(added.map((entry) => entry.date));
    return { added: added.length, renamed: renamed.length, year: Number((added[0] ?? renamed[0])!.date.slice(0, 4)) };
  });
}
