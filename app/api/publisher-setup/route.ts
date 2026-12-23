import { claimPublisherAdmin, requestPublisherSetup } from "@/lib/auth/publisher-admin";
import { PublisherSetupError } from "@/lib/auth/publisher";
import { clientIp } from "@/lib/client-ip";
import { getEnv, requireAppUrl } from "@/lib/env";

const headers = { "Cache-Control": "no-store" };
const reply = (body: Record<string, unknown>, status: number) => Response.json(body, { status, headers });

export async function POST(request: Request) {
  if (getEnv().MAINTENANCE_MODE === "1") return reply({ error: "maintenance" }, 503);
  try {
    const origin = requireAppUrl();
    if (request.headers.get("origin") !== origin) {
      return reply({ error: "Request origin was not accepted." }, 403);
    }
    if (!request.headers.get("content-type")?.startsWith("application/json")) {
      return reply({ error: "Unsupported form data." }, 415);
    }
    const input = await request.json().catch(() => null);
    if (!input || typeof input !== "object" || Array.isArray(input)) return reply({ error: "Enter your account details." }, 400);
    const address = typeof input.email === "string" ? input.email : "";
    const ip = clientIp(request.headers);
    if (input.action === "send-link") {
      await requestPublisherSetup(address, origin, ip);
      return reply({ message: "If this is the publisher’s email, you’ll receive a sign-in link." }, 200);
    }
    await claimPublisherAdmin(input, ip);
    return reply({ ok: true }, 201);
  } catch (error) {
    if (error instanceof PublisherSetupError) return reply({ error: error.message }, error.status);
    return reply({ error: "Could not finish setting up Neander Employee Directory & Leave. Try again shortly." }, 503);
  }
}
