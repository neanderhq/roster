import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { policies } from "@/lib/authz/policies";
import type { Viewer } from "@/lib/authz/viewer";
import { EMAIL_OFF, emailIsOff } from "@/lib/email/state";
import { DomainError } from "@/lib/errors";

export type EmailCounts = Record<"pending" | "sending" | "sent" | "failed" | "dead", number>;

export type ProblemEmail = {
  id: string;
  kind: string;
  /** `a***@roster.test` */
  recipient: string;
  status: "failed" | "dead";
  attempts: number;
  lastError: string | null;
  nextAttemptAt: string | null;
  /** False once the payload was cleared: such a row cannot be sent again. */
  retryable: boolean;
  createdAt: string;
};

/** First letter, three stars, then the domain. Anything that is not an address becomes `***`. */
export function maskEmail(address: string): string {
  const at = address.lastIndexOf("@");
  if (at < 1) return "***";
  return `${address[0]}***${address.slice(at)}`;
}

function requireEmailAdmin(viewer: Viewer): void {
  if (!policies.manageEmailDelivery.check(viewer)) throw new DomainError("FORBIDDEN", "Not allowed");
}

export async function emailCounts(viewer: Viewer): Promise<EmailCounts> {
  requireEmailAdmin(viewer);
  const result = await db().execute<{ status: keyof EmailCounts; n: string }>(sql`SELECT status, count(*) AS n FROM email_outbox GROUP BY status`);
  const counts: EmailCounts = { pending: 0, sending: 0, sent: 0, failed: 0, dead: 0 };
  for (const row of result.rows) counts[row.status] = Number(row.n);
  // Nothing is on its way while email is off.
  if (emailIsOff()) return { pending: 0, sending: 0, failed: 0, sent: counts.sent, dead: counts.dead + counts.pending + counts.sending + counts.failed };
  return counts;
}

/** The rows someone has to know about. While email is off that is every email that was not sent. */
const problem = () => (emailIsOff() ? sql`status <> 'sent'` : sql`status IN ('failed', 'dead')`);

/** Failed and dead emails, newest first. At most 200 are shown. */
export async function listProblemEmails(viewer: Viewer): Promise<ProblemEmail[]> {
  requireEmailAdmin(viewer);
  const result = await db().execute<{
    id: string;
    kind: string;
    to_email: string;
    status: "failed" | "dead";
    attempts: number;
    last_error: string | null;
    next_attempt_at: string | null;
    has_payload: boolean;
    created_at: string;
  }>(sql`
    SELECT id, kind, to_email, status, attempts, last_error, next_attempt_at, payload IS NOT NULL AS has_payload, created_at
    FROM email_outbox
    WHERE ${problem()}
    ORDER BY created_at DESC, id
    LIMIT 200
  `);
  const off = emailIsOff();
  return result.rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    recipient: maskEmail(row.to_email),
    status: off ? "dead" : row.status,
    attempts: row.attempts,
    lastError: off && row.status !== "dead" ? EMAIL_OFF : row.last_error,
    nextAttemptAt: !off && row.status === "failed" && row.next_attempt_at ? new Date(row.next_attempt_at).toISOString() : null,
    retryable: row.has_payload && !off,
    createdAt: new Date(row.created_at).toISOString(),
  }));
}

export type AttentionCounts = { problemEmails: number; negativeBalances: number };

/** The HR dashboard's "needs attention" figures. */
export async function loadAttention(viewer: Viewer, year: number): Promise<AttentionCounts> {
  requireEmailAdmin(viewer);
  const [emails, negatives] = await Promise.all([
    db().execute<{ n: string }>(sql`SELECT count(*) AS n FROM email_outbox WHERE ${problem()}`),
    db().execute<{ n: string }>(sql`SELECT count(*) AS n FROM v_balance_summary vb JOIN staff s ON s.user_id = vb.staff_id WHERE vb.year = ${year} AND vb.available < 0 AND s.status <> 'deactivated'`),
  ]);
  return { problemEmails: Number(emails.rows[0]?.n ?? 0), negativeBalances: Number(negatives.rows[0]?.n ?? 0) };
}
