import "server-only";
import { z } from "zod";
import { policies } from "@/lib/authz/policies";
import { authorizedRoute } from "@/lib/authz/wrap";
import { getClock } from "@/lib/clock";
import { withTransaction } from "@/lib/db/tx";
import { appLink } from "@/lib/email/links";
import { enqueueEmail } from "@/lib/email/outbox";
import { ensureOutboxSchedule } from "@/lib/email/schedule";
import { emailTransport, requireAppUrl } from "@/lib/env";

const input = z.object({ to: z.string().trim().max(254).pipe(z.email()) }).strict();
const headers = { "Cache-Control": "no-store" };

/** Queues a delivery test so it exercises the same worker as scheduled email retries. */
export const POST = authorizedRoute(policies.manageEmailDelivery, async (viewer, request) => {
  const appUrl = requireAppUrl();
  if (request.headers.get("origin") !== new URL(appUrl).origin) return new Response(null, { status: 403 });
  if (emailTransport() !== "ses" || !appUrl.startsWith("https://")) {
    return Response.json({ error: "Managed email is unavailable." }, { status: 503, headers });
  }
  const raw = await request.text();
  if (raw.length > 1024) return new Response(null, { status: 413 });
  const destination = input.safeParse(await new Response(raw).json().catch(() => null));
  if (!destination.success) return Response.json({ error: "Enter a valid email address." }, { status: 400, headers });
  await ensureOutboxSchedule();
  const reference = crypto.randomUUID();
  const hour = getClock().now().toISOString().slice(0, 13);
  const id = await withTransaction((tx) => enqueueEmail(tx, {
    kind: "test",
    to: destination.data.to,
    payload: { link: appLink("/admin/email", { delivery: reference }) },
    idempotencyKey: `email-test:${viewer.userId}:${hour}`,
  }));
  if (!id) return Response.json({ error: "A delivery test is already queued this hour." }, { status: 429, headers });
  return Response.json({ id, reference }, { status: 202, headers });
});
