import "server-only";
import { sql } from "drizzle-orm";
import { getClock } from "@/lib/clock";
import { withTransaction } from "@/lib/db/tx";
import { findRequest } from "./core";
import { notifyReminder } from "./notify";

/** Days a request may wait before whoever decides it is reminded, and days between later reminders. */
export const REMIND_AFTER_DAYS = 3;
export const REMIND_EVERY_DAYS = 7;
const DAY = 86_400;

/**
 * Queues a reminder for every request that has waited too long. Called by the scheduled job every
 * few minutes: each reminder has a key of its own, so running it again queues nothing. A change of
 * the request starts the wait again. After a long pause one reminder is sent, not all that were missed.
 */
export async function queueReminders(limit = 100): Promise<number> {
  const now = getClock().now().toISOString();
  return withTransaction(async (tx) => {
    const due = await tx.execute<{ id: string; employee_name: string; number: number }>(sql`
      SELECT * FROM (
        SELECT r.id, r.revision, u.name AS employee_name,
               floor((EXTRACT(epoch FROM ${now}::timestamptz - sent.at) - ${REMIND_AFTER_DAYS * DAY}) / ${REMIND_EVERY_DAYS * DAY})::int AS number
        FROM leave_requests r
        JOIN staff s ON s.user_id = r.employee_id AND s.status <> 'deactivated'
        JOIN "user" u ON u.id = r.employee_id
        JOIN LATERAL (
          SELECT min(e.created_at) AS at FROM leave_request_events e WHERE e.request_id = r.id AND e.revision = r.revision AND e.to_status = 'pending'
        ) sent ON sent.at <= ${now}::timestamptz - make_interval(days => ${REMIND_AFTER_DAYS})
        WHERE r.status = 'pending'
      ) waiting
      WHERE NOT EXISTS (
        SELECT 1 FROM email_outbox o WHERE o.kind = 'request_reminder' AND starts_with(o.idempotency_key, 'reminder:' || waiting.id || ':' || waiting.revision || ':' || waiting.number || ':')
      )
      ORDER BY id LIMIT ${limit}
    `);
    let queued = 0;
    for (const row of due.rows) {
      const request = await findRequest(tx, row.id);
      if (request?.status === "pending") queued += (await notifyReminder(tx, request, row.employee_name, row.number)).length;
    }
    return queued;
  });
}
