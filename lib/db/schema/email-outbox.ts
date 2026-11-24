import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const emailStatus = pgEnum("email_status", [
  "pending",
  "sending",
  "sent",
  "failed",
  "dead",
]);

/** `payload` is cleared (set to NULL) as soon as the email is sent. */
export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    idempotencyKey: text("idempotency_key").notNull(),
    kind: text("kind").notNull(),
    toEmail: text("to_email").notNull(),
    payload: jsonb("payload"),
    status: emailStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    lockedUntil: timestamp("locked_until", { withTimezone: true, mode: "string" }),
    providerMessageId: text("provider_message_id"),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    uniqueIndex("email_outbox_idempotency_key").on(table.idempotencyKey),
    index("email_outbox_ready_idx")
      .on(table.nextAttemptAt)
      .where(sql`${table.status} IN ('pending', 'failed')`),
    check("email_outbox_attempts_non_negative", sql`${table.attempts} >= 0`),
  ],
);
