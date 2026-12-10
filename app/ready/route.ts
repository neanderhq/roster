import { startupReadiness } from "@/lib/db/startup-readiness";

export function GET() {
  return new Response(null, {
    status: startupReadiness() === true ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
