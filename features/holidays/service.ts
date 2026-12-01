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
import { onHolidaysChanged } from "@/features/leave/holiday-hook";
import { parseHolidayLines, type HolidayLineError } from "./parse";
import { addHolidaySchema, bulkHolidaysSchema, deleteHolidaySchema, updateHolidaySchema } from "./schema";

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

const duplicateDate = () => new DomainError("DUPLICATE", "There is already a holiday on this date", { date: ["Already a holiday"] });

export async function addHoliday(actor: Viewer, rawInput: unknown): Promise<{ id: string }> {
  requireHr(actor);
  const parsed = addHolidaySchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const { date, name } = parsed.data;
  return withRecalc(actor.userId, async (tx, recalc) => {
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

export type BulkPreviewRow = { line: number; date: string; name: string };
export type BulkPreview = { rows: BulkPreviewRow[]; errors: HolidayLineError[] };

function readBulk(rawInput: unknown) {
  const parsed = bulkHolidaysSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  return parseHolidayLines(parsed.data.text);
}

/** Checks a pasted list against the file format and the existing holidays. Writes nothing. */
export async function previewHolidaysBulk(actor: Viewer, rawInput: unknown): Promise<BulkPreview> {
  requireHr(actor);
  const { entries, errors } = readBulk(rawInput);
  const existing = entries.length
    ? await db().select({ date: holidays.date }).from(holidays).where(inArray(holidays.date, entries.map((entry) => entry.date)))
    : [];
  const taken = new Set(existing.map((row) => row.date));
  const all = [...errors];
  const rows: BulkPreviewRow[] = [];
  for (const entry of entries) {
    if (taken.has(entry.date)) all.push({ line: entry.line, text: `${entry.date} ${entry.name}`, message: `${entry.date} is already a holiday` });
    else rows.push({ line: entry.line, date: entry.date, name: entry.name });
  }
  return { rows, errors: all.sort((a, b) => a.line - b.line) };
}

/** Inserts every line in one transaction, or none of them when any line has an error. */
export async function addHolidaysBulk(actor: Viewer, rawInput: unknown): Promise<{ added: number }> {
  requireHr(actor);
  const { entries, errors } = readBulk(rawInput);
  if (errors.length > 0 || entries.length === 0) {
    const first = errors[0];
    throw new DomainError("INVALID", first ? `Line ${first.line}: ${first.message}` : "Paste at least one holiday", {
      text: errors.map((error) => `Line ${error.line}: ${error.message}`),
    });
  }
  return withRecalc(actor.userId, async (tx, recalc) => {
    const existing = await tx.select({ date: holidays.date }).from(holidays).where(inArray(holidays.date, entries.map((entry) => entry.date)));
    if (existing.length > 0) {
      const taken = new Set(existing.map((row) => row.date));
      const messages = entries.filter((entry) => taken.has(entry.date)).map((entry) => `Line ${entry.line}: ${entry.date} is already a holiday`);
      throw new DomainError("DUPLICATE", messages[0]!, { text: messages });
    }
    const inserted = await tx
      .insert(holidays)
      .values(entries.map((entry) => ({ date: entry.date, name: entry.name })))
      .returning({ id: holidays.id, date: holidays.date, name: holidays.name });
    for (const row of inserted) {
      await writeAudit(tx, { actorId: actor.userId, action: "holiday.added", entityType: "holiday", entityId: row.id, after: { date: row.date, name: row.name } });
    }
    await recalc(inserted.map((row) => row.date as IsoDate));
    return { added: inserted.length };
  });
}

