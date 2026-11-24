import "server-only";
import type { Tx } from "./db/tx";
import { auditLog } from "./db/schema";

type Json = Record<string, unknown>;

export type AuditEntry = {
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before?: Json;
  after?: Json;
  requestId?: string;
  ip?: string;
};

/**
 * Keeps only the fields whose values differ. With just one side present (create or
 * delete) that whole side is kept, because every field changed.
 */
export function changedFields(before?: Json, after?: Json): { before?: Json; after?: Json } {
  if (!before || !after) return { before, after };
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changedBefore: Json = {};
  const changedAfter: Json = {};
  for (const key of keys) {
    if (JSON.stringify(before[key]) === JSON.stringify(after[key])) continue;
    if (key in before) changedBefore[key] = before[key];
    if (key in after) changedAfter[key] = after[key];
  }
  return { before: changedBefore, after: changedAfter };
}

/** Writes an audit row inside the caller's transaction, so it commits with the change. */
export async function writeAudit(tx: Tx, entry: AuditEntry): Promise<void> {
  const { before, after } = changedFields(entry.before, entry.after);
  await tx.insert(auditLog).values({
    actorId: entry.actorId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    before: before ?? null,
    after: after ?? null,
    requestId: entry.requestId ?? null,
    ip: entry.ip ?? null,
  });
}
