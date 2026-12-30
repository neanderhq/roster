import "server-only";
import { and, eq, like } from "drizzle-orm";
import { db } from "../db/client";
import { withTransaction, type Tx } from "../db/tx";
import { staff, verification } from "../db/schema";
import { drainAfterCommit, enqueueEmail } from "../email/outbox";
import { logger } from "../logger";
import { hashToken, newToken } from "./tokens";

type ResetUser = { id: string; email: string };

/** How long a link to choose a new password works, sent by email or made by HR. */
export const RESET_LINK_SECONDS = 3600;
const RESET_PREFIX = "reset-password:";

/** Every open link to choose a new password for this person stops working. */
export async function endResetLinks(tx: Tx, userId: string): Promise<void> {
  await tx.delete(verification).where(and(eq(verification.value, userId), like(verification.identifier, `${RESET_PREFIX}%`)));
}

/** A link of the same kind as in the email, stored where Better Auth looks for it. Older ones stop working. */
export async function createResetToken(tx: Tx, userId: string): Promise<string> {
  await endResetLinks(tx, userId);
  const token = newToken();
  // Better Auth compares with the real time, so this does too.
  await tx.insert(verification).values({ id: crypto.randomUUID(), identifier: `${RESET_PREFIX}${token}`, value: userId, expiresAt: new Date(Date.now() + RESET_LINK_SECONDS * 1000) });
  return token;
}

/**
 * Better Auth calls this for every request that matches an account. Only active staff
 * get an email; everyone else gets nothing, and the caller sees the same response. The
 * link is stored in the outbox and never logged.
 */
export async function sendResetPasswordEmail({ user, url, token }: { user: ResetUser; url: string; token: string }) {
  try {
    const [row] = await db().select({ status: staff.status }).from(staff).where(eq(staff.userId, user.id)).limit(1);
    if (row?.status !== "active") return;
    const id = await withTransaction((tx) =>
      enqueueEmail(tx, {
        kind: "password_reset",
        to: user.email,
        payload: { link: url },
        idempotencyKey: `reset:${user.id}:${hashToken(token).slice(0, 16)}`,
      }),
    );
    await drainAfterCommit([id]);
  } catch (error) {
    // Never rethrow or log the cause: query errors can carry the link as a parameter.
    logger.error("auth.reset_email_failed", { reason: error instanceof Error ? error.name : "unknown" });
  }
}

/** After a reset and after a change on /account: other open links end, and the person is told. */
export async function afterPasswordChange(user: ResetUser): Promise<void> {
  try {
    await withTransaction((tx) => endResetLinks(tx, user.id));
  } catch (error) {
    logger.error("auth.reset_links_not_ended", { reason: error instanceof Error ? error.name : "unknown" });
  }
  try {
    const id = await withTransaction((tx) =>
      enqueueEmail(tx, {
        kind: "password_changed",
        to: user.email,
        payload: {},
        idempotencyKey: `password-changed:${user.id}:${crypto.randomUUID()}`,
      }),
    );
    await drainAfterCommit([id]);
  } catch (error) {
    logger.error("auth.password_changed_email_failed", { reason: error instanceof Error ? error.name : "unknown" });
  }
}
