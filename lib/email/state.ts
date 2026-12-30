import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { emailTransport, getEnv } from "../env";

/** What a row says when it was closed because this app could not send email. */
export const EMAIL_OFF = "Email is not set up";

/** True when nothing this app writes can be sent: the settings it needs to send email are missing. */
export function emailIsOff(): boolean {
  if (emailTransport() !== "ses") return false;
  const { APP_URL, AWS_REGION, AWS_SES_CONFIGURATION_SET, NEANDER_EMAIL_FROM, AWS_SCHEDULER_GROUP, AWS_SCHEDULER_EXECUTION_ROLE_ARN, ROSTER_OUTBOX_FUNCTION_ARN } = getEnv();
  if (!AWS_REGION || !AWS_SES_CONFIGURATION_SET || !NEANDER_EMAIL_FROM) return true;
  // A published app does not send without its schedule either; see schedule.ts.
  return !!APP_URL?.startsWith("https://") && (!AWS_SCHEDULER_GROUP || !AWS_SCHEDULER_EXECUTION_ROLE_ARN || !ROSTER_OUTBOX_FUNCTION_ARN);
}

/** How the email of an invitation went. `waiting` is tried again by itself; `unsent` is not. */
export type Delivery = "sent" | "waiting" | "unsent";

export const invitationKey = (invitationId: string) => `invite:${invitationId}`;

/** For a query that has the id of an invitation. An invitation without an email was never sent. */
export const deliverySql = (invitationId: SQL) => {
  const waiting = emailIsOff() ? sql`'unsent'` : sql`'waiting'`;
  return sql<Delivery>`COALESCE((
    SELECT CASE e.status WHEN 'sent' THEN 'sent' WHEN 'dead' THEN 'unsent' ELSE ${waiting} END
    FROM email_outbox e WHERE e.idempotency_key = 'invite:' || ${invitationId}::text), 'unsent')`;
};
