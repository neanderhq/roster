import "server-only";
import { emailTransport, getEnv } from "@/lib/env";
import type { FakeSender } from "@/lib/email/fake-sender";
import { getEmailSender } from "@/lib/email";

export const dynamic = "force-dynamic";

/**
 * E2E only. Shows what the in-memory FakeSender received, so a browser test can follow an
 * emailed link. It answers 404 unless EMAIL_TRANSPORT=fake and the local-origin test gate
 * (ROSTER_ALLOW_FIXED_CLOCK=1, which lib/env.ts refuses for any non-local APP_URL) is on.
 */
export async function GET(request: Request): Promise<Response> {
  const enabled = getEnv().ROSTER_ALLOW_FIXED_CLOCK === "1" && emailTransport() === "fake";
  if (!enabled) return new Response(null, { status: 404 });
  // Not `instanceof`: Next bundles this route and the code that created the sender separately,
  // so each has its own FakeSender class.
  const sender = getEmailSender() as Partial<FakeSender>;
  if (!Array.isArray(sender.sent)) return new Response(null, { status: 404 });
  const to = new URL(request.url).searchParams.get("to");
  const messages = sender.sent
    .filter((record) => !to || record.message.to === to)
    .map(({ message }) => ({ to: message.to, subject: message.subject, text: message.text }));
  return Response.json({ messages }, { headers: { "Cache-Control": "no-store" } });
}
