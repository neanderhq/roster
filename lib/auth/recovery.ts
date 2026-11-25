import "server-only";
import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { withTransaction } from "../db/tx";
import { staff } from "../db/schema";
import { drainAfterCommit, enqueueEmail } from "../email/outbox";
import { logger } from "../logger";
import { hashToken } from "./tokens";

type ResetUser = { id: string; email: string };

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

/** Queues the "password changed" notice. Used after a reset and after a change on /account. */
export async function sendPasswordChangedEmail(user: ResetUser): Promise<void> {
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
