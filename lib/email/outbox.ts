import "server-only";
import { sql } from "drizzle-orm";
import { getClock } from "../clock";
import { db } from "../db/client";
import type { Tx } from "../db/tx";
import { emailOutbox } from "../db/schema";
import { logger } from "../logger";
import { getEmailSender } from "./index";
import { ensureOutboxSchedule } from "./schedule";
import { renderEmail } from "./render";
import { SendError, sanitizeErrorMessage } from "./sender";
import { EMAIL_OFF, emailIsOff } from "./state";
import { isEmailKind, registry, type EmailKind } from "./templates/registry";
import type { z } from "zod";

/** Minutes to wait after the 1st, 2nd, ... 5th failed attempt. A 6th failure is dead. */
export const BACKOFF_MINUTES = [1, 5, 30, 120, 720] as const;
export const MAX_ATTEMPTS = BACKOFF_MINUTES.length + 1;
const LOCK_MINUTES = 2;
const RETENTION_DAYS = 90;
/** An email nobody tried to send for this long is old news. */
const STALE_DAYS = 3;
let scheduleReady: Promise<void> | undefined;

/** Lazy product initialization keeps health/sign-in probes free of provider calls. */
async function prepareSchedule(): Promise<void> {
  scheduleReady ??= ensureOutboxSchedule();
  try { await scheduleReady; }
  catch (error) { scheduleReady = undefined; throw error; }
}

const addMinutes = (from: Date, minutes: number) => new Date(from.getTime() + minutes * 60_000);

export type EnqueueInput<K extends EmailKind> = {
  kind: K;
  to: string;
  payload: z.input<(typeof registry)[K]["payloadSchema"]>;
  idempotencyKey: string;
};

/**
 * Writes the email in the caller's transaction, so it exists only if the change that
 * caused it commits. Returns the row id, or null when the idempotency key already exists.
 */
export async function enqueueEmail<K extends EmailKind>(
  tx: Tx,
  { kind, to, payload, idempotencyKey }: EnqueueInput<K>,
): Promise<string | null> {
  if (!isEmailKind(kind)) throw new Error(`Unknown email kind: ${String(kind)}`);
  const validated = registry[kind].payloadSchema.parse(payload);
  const rows = await tx
    .insert(emailOutbox)
    .values({
      kind,
      toEmail: to,
      payload: validated,
      idempotencyKey,
      nextAttemptAt: getClock().now().toISOString(),
    })
    .onConflictDoNothing({ target: emailOutbox.idempotencyKey })
    .returning({ id: emailOutbox.id });
  return rows[0]?.id ?? null;
}

type ClaimedRow = {
  id: string;
  kind: string;
  to_email: string;
  payload: unknown;
  idempotency_key: string;
  attempts: number;
};

export type DrainResult = { sent: number; failed: number; dead: number; remaining: number };

const dueCondition = (now: string) => sql`(
  (status IN ('pending', 'failed') AND next_attempt_at <= ${now}::timestamptz)
  OR (status = 'sending' AND locked_until < ${now}::timestamptz)
)`;

/**
 * Closes emails that must not go out any more: all of them while email is off, so nothing old is sent
 * when it is switched on later, and otherwise those that have been due for days. The payload goes too,
 * because it can hold a link.
 */
async function closeUnsendable(now: Date): Promise<number> {
  const off = emailIsOff();
  const stale = new Date(now.getTime() - STALE_DAYS * 86_400_000).toISOString();
  const which = off
    ? sql`status IN ('pending', 'sending', 'failed')`
    : sql`(status IN ('pending', 'failed') AND next_attempt_at < ${stale}::timestamptz) OR (status = 'sending' AND locked_until < ${stale}::timestamptz)`;
  const closed = await db().execute(sql`
    UPDATE email_outbox SET status = 'dead', payload = NULL, locked_until = NULL, last_error = ${off ? EMAIL_OFF : "Too old to send"} WHERE ${which}
  `);
  const count = closed.rowCount ?? 0;
  if (count > 0) logger.warn("email.closed", { count, reason: off ? "email is off" : "too old" });
  return count;
}

/** The email of an invitation that no longer counts is not sent. */
export async function dropQueuedEmail(tx: Tx, idempotencyKey: string): Promise<void> {
  await tx.execute(sql`DELETE FROM email_outbox WHERE idempotency_key = ${idempotencyKey} AND status <> 'sent'`);
}

/**
 * Claims due rows with FOR UPDATE SKIP LOCKED, sends them, and records the outcome.
 * Concurrent callers never claim the same row. A claimed row whose sender crashed is
 * picked up again once `locked_until` passes.
 */
export async function drainOutbox({
  limit = 10,
  budgetMs = 4000,
  ids,
}: { limit?: number; budgetMs?: number; ids?: string[] } = {}): Promise<DrainResult> {
  const clock = getClock();
  const closed = await closeUnsendable(clock.now());
  if (emailIsOff()) return { sent: 0, failed: 0, dead: closed, remaining: 0 };
  await prepareSchedule();
  // Asked for before a row is claimed, so a sender that cannot start leaves no row behind as "sending".
  const sender = getEmailSender();
  const started = Date.now();
  const result: DrainResult = { sent: 0, failed: 0, dead: 0, remaining: 0 };
  const claimNow = clock.now();
  const now = claimNow.toISOString();
  const lockedUntil = addMinutes(claimNow, LOCK_MINUTES).toISOString();
  // An empty list must match nothing, not everything.
  const idFilter = ids
    ? ids.length > 0
      ? sql`AND id IN (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})`
      : sql`AND false`
    : sql``;

  const claimed = await db().execute<ClaimedRow>(sql`
    UPDATE email_outbox
    SET status = 'sending', locked_until = ${lockedUntil}::timestamptz, attempts = attempts + 1
    WHERE id IN (
      SELECT id FROM email_outbox
      WHERE ${dueCondition(now)} ${idFilter}
      ORDER BY created_at
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id, kind, to_email, payload, idempotency_key, attempts
  `);

  for (const row of claimed.rows) {
    if (Date.now() - started >= budgetMs) {
      // Out of time: hand the row back untouched so the next drain sees it as due.
      await db().execute(sql`
        UPDATE email_outbox
        SET status = 'pending', locked_until = NULL, attempts = attempts - 1
        WHERE id = ${row.id} AND status = 'sending'
      `);
      continue;
    }
    const outcome = await deliver(row, sender);
    result[outcome] += 1;
  }

  const remaining = await db().execute<{ count: string }>(
    sql`SELECT count(*) AS count FROM email_outbox WHERE ${dueCondition(clock.now().toISOString())}`,
  );
  result.remaining = Number(remaining.rows[0]?.count ?? 0);
  return result;
}

async function deliver(
  row: ClaimedRow,
  sender: ReturnType<typeof getEmailSender>,
): Promise<"sent" | "failed" | "dead"> {
  try {
    if (!isEmailKind(row.kind)) throw new SendError("permanent", "unknown email kind");
    if (row.payload === null || row.payload === undefined) throw new SendError("permanent", "payload missing");
    let rendered;
    try {
      rendered = await renderEmail(row.kind, row.payload);
    } catch {
      throw new SendError("permanent", "template could not be rendered");
    }
    const { providerId } = await sender.send(
      { to: row.to_email, kind: row.kind, ...rendered },
      { idempotencyKey: row.idempotency_key },
    );
    const sentAt = getClock().now().toISOString();
    await db().execute(sql`
      UPDATE email_outbox
      SET status = 'sent', sent_at = ${sentAt}::timestamptz, provider_message_id = ${providerId},
          payload = NULL, locked_until = NULL, last_error = NULL
      WHERE id = ${row.id}
    `);
    logger.info("email.sent", { id: row.id, kind: row.kind, attempts: row.attempts });
    return "sent";
  } catch (error) {
    const permanent = error instanceof SendError && error.kind === "permanent";
    const message = sanitizeErrorMessage(error instanceof Error ? error.message : "send failed");
    const dead = permanent || row.attempts >= MAX_ATTEMPTS;
    if (dead) {
      await db().execute(sql`
        UPDATE email_outbox SET status = 'dead', last_error = ${message}, locked_until = NULL WHERE id = ${row.id}
      `);
      logger.error("email.dead", { id: row.id, kind: row.kind, attempts: row.attempts, reason: message });
      return "dead";
    }
    const next = addMinutes(getClock().now(), BACKOFF_MINUTES[row.attempts - 1]!).toISOString();
    await db().execute(sql`
      UPDATE email_outbox
      SET status = 'failed', last_error = ${message}, next_attempt_at = ${next}::timestamptz, locked_until = NULL
      WHERE id = ${row.id}
    `);
    logger.warn("email.retry", { id: row.id, kind: row.kind, attempts: row.attempts, reason: message });
    return "failed";
  }
}

/**
 * Call after the transaction that enqueued the emails has committed. Awaited, because
 * on Cloud Run the CPU is throttled once the response is sent. Never throws.
 */
export async function drainAfterCommit(ids: Array<string | null | undefined>): Promise<void> {
  const real = ids.filter((id): id is string => typeof id === "string");
  if (real.length === 0) return;
  try {
    await drainOutbox({ ids: real, limit: 10, budgetMs: 4000 });
  } catch (error) {
    logger.error("email.drain_after_commit_failed", {
      reason: sanitizeErrorMessage(error instanceof Error ? error.message : "unknown"),
    });
  }
}

/** Deletes finished outbox rows after 90 days and throttle events after one day. */
export async function cleanupOutbox(): Promise<{ outbox: number; throttle: number }> {
  const now = getClock().now();
  const outboxCutoff = new Date(now.getTime() - RETENTION_DAYS * 86_400_000).toISOString();
  const throttleCutoff = new Date(now.getTime() - 86_400_000).toISOString();
  const outbox = await db().execute(sql`
    DELETE FROM email_outbox
    WHERE status IN ('sent', 'dead') AND created_at < ${outboxCutoff}::timestamptz
  `);
  const throttle = await db().execute(sql`
    DELETE FROM throttle_events WHERE created_at < ${throttleCutoff}::timestamptz
  `);
  // Better Auth keeps `last_request` as epoch milliseconds.
  await db().execute(sql`DELETE FROM rate_limit WHERE last_request < ${new Date(throttleCutoff).getTime()}`);
  return { outbox: outbox.rowCount ?? 0, throttle: throttle.rowCount ?? 0 };
}
