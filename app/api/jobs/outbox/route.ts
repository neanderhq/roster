import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { getEnv } from "@/lib/env";
import { emailIsOff } from "@/lib/email/state";
import { cleanupOutbox, drainOutbox } from "@/lib/email/outbox";
import { queueReminders } from "@/features/leave/reminders";
import { cleanupImports } from "@/features/imports/service";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };

const digest = (value: string) => createHash("sha256").update(value).digest();

function authorised(request: Request): boolean {
  const { JOBS_SECRET } = getEnv();
  if (!JOBS_SECRET) return false;
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer (.+)$/.exec(header);
  if (!match) return false;
  // Hash both sides so the comparison is constant-time and length-independent.
  return timingSafeEqual(digest(match[1]!), digest(JOBS_SECRET));
}

/** Scheduler entry point: queues reminders, drains due emails, then removes expired rows. Returns counts only. */
export async function POST(request: Request): Promise<Response> {
  if (!authorised(request)) {
    return Response.json({ error: "unauthorized" }, { status: 401, headers });
  }
  try {
    // A reminder that cannot be queued must not keep other emails from being sent.
    const reminders = emailIsOff() ? 0 : await queueReminders().catch((error: unknown) => {
      logger.error("jobs.reminders_failed", { reason: error instanceof Error ? error.name : "unknown" });
      return 0;
    });
    const drained = await drainOutbox({ limit: 50, budgetMs: 20_000 });
    const cleaned = await cleanupOutbox();
    const importsCleaned = await cleanupImports();
    return Response.json({ ...drained, reminders, cleaned, importsCleaned }, { headers });
  } catch (error) {
    logger.error("jobs.outbox_failed", { reason: error instanceof Error ? error.name : "unknown" });
    return Response.json({ error: "failed" }, { status: 500, headers });
  }
}
