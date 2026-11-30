import "server-only";
import { sql } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import { db } from "@/lib/db/client";
import { withTransaction } from "@/lib/db/tx";
import { drainOutbox } from "@/lib/email/outbox";
import { enqueueInvitationEmail, insertInvitation } from "@/features/staff/service";

const BATCH = 20;

/**
 * After a restore: a fresh invitation for every `invited` person, HR admins first, each in its
 * own transaction with its outbox row and audit entry; then the emails go out 20 at a time.
 */
export async function sendRestoreInvites(): Promise<{ invited: number; sent: number; failed: number }> {
  const people = await db().execute<{ user_id: string; email: string; hr: boolean }>(sql`
    SELECT s.user_id, u.email, u.role = 'hr_admin' AS hr FROM staff s JOIN "user" u ON u.id = s.user_id
    WHERE s.status = 'invited'
    ORDER BY (u.role = 'hr_admin') DESC, u.email
  `);
  const hrIds: string[] = [];
  const otherIds: string[] = [];
  for (const person of people.rows) {
    const emailId = await withTransaction(async (tx) => {
      const { token, invitationId } = await insertInvitation(tx, person.user_id, null);
      const id = await enqueueInvitationEmail(tx, { to: person.email, inviter: "Roster", token, invitationId });
      await writeAudit(tx, { actorId: null, action: "staff.invited", entityType: "staff", entityId: person.user_id, after: { invitationId, restored: true } });
      return id;
    });
    if (emailId) (person.hr ? hrIds : otherIds).push(emailId);
  }
  // HR admins go out in their own batches first, so they can help everyone else sign in.
  const batches: string[][] = [];
  for (const ids of [hrIds, otherIds]) for (let start = 0; start < ids.length; start += BATCH) batches.push(ids.slice(start, start + BATCH));
  let sent = 0;
  let failed = 0;
  for (const ids of batches) {
    const result = await drainOutbox({ ids, limit: BATCH, budgetMs: 60_000 });
    sent += result.sent;
    failed += result.failed + result.dead;
  }
  return { invited: people.rows.length, sent, failed };
}
