import "server-only";
import { sql } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import { getClock } from "@/lib/clock";
import { withTransaction } from "@/lib/db/tx";
import { drainAfterCommit } from "@/lib/email/outbox";
import { emailIsOff } from "@/lib/email/state";
import { DomainError } from "@/lib/errors";
import type { Viewer } from "@/lib/authz/viewer";

type Row = { id: string; status: string; attempts: number; has_payload: boolean };

function refuseWhileOff() {
  if (emailIsOff()) throw new DomainError("INVALID", "Email is not set up, so nothing can be sent");
}

/** Puts one locked row back in the queue. Throws for rows that cannot or need not be retried. */
async function requeue(tx: Parameters<Parameters<typeof withTransaction>[0]>[0], viewer: Viewer, row: Row, now: string): Promise<boolean> {
  if (row.status === "sent") throw new DomainError("CONFLICT", "Already sent", undefined, { status: "sent" });
  // Waiting or being sent already: pressing the button again changes nothing.
  if (row.status === "pending" || row.status === "sending") return false;
  if (!row.has_payload) throw new DomainError("INVALID", "This email is too old to send again");
  const attempts = row.status === "dead" ? 0 : row.attempts;
  await tx.execute(sql`
    UPDATE email_outbox
    SET status = 'pending', next_attempt_at = ${now}::timestamptz, attempts = ${attempts}, locked_until = NULL
    WHERE id = ${row.id}
  `);
  await writeAudit(tx, {
    actorId: viewer.userId,
    action: "email.retry",
    entityType: "email_outbox",
    entityId: row.id,
    before: { status: row.status, attempts: row.attempts },
    after: { status: "pending", attempts },
  });
  return true;
}

/**
 * "Retry now" for one failed or dead email: back to pending, due now (a dead one also gets
 * its attempts reset), then sent straight away. The provider idempotency key stays the same,
 * so pressing it twice, or racing the background job, still sends once.
 */
export async function retryEmail(viewer: Viewer, id: string): Promise<{ queued: boolean }> {
  refuseWhileOff();
  const now = getClock().now().toISOString();
  const queued = await withTransaction(async (tx) => {
    const found = await tx.execute<Row>(sql`SELECT id, status, attempts, payload IS NOT NULL AS has_payload FROM email_outbox WHERE id = ${id}::uuid FOR UPDATE`);
    const row = found.rows[0];
    if (!row) throw new DomainError("NOT_FOUND", "Not found");
    return requeue(tx, viewer, row, now);
  });
  await drainAfterCommit([id]);
  return { queued };
}

/** "Retry all failed": every failed email that still has its payload. Dead ones are retried one by one. */
export async function retryAllFailed(viewer: Viewer): Promise<{ queued: number }> {
  refuseWhileOff();
  const now = getClock().now().toISOString();
  const ids = await withTransaction(async (tx) => {
    const found = await tx.execute<Row>(sql`
      SELECT id, status, attempts, payload IS NOT NULL AS has_payload FROM email_outbox
      WHERE status = 'failed' AND payload IS NOT NULL
      ORDER BY created_at LIMIT 200 FOR UPDATE
    `);
    const queued: string[] = [];
    for (const row of found.rows) if (await requeue(tx, viewer, row, now)) queued.push(row.id);
    return queued;
  });
  // The drain takes ten at a time; the job picks up the rest.
  for (let i = 0; i < ids.length; i += 10) await drainAfterCommit(ids.slice(i, i + 10));
  return { queued: ids.length };
}
