import { databaseReadiness } from "@/lib/db/startup-readiness";

export const runtime = "nodejs";

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  if (await databaseReadiness()) {
    return Response.json({ status: "ok", database: "connected" }, { headers });
  }
  return Response.json(
    { status: "unavailable", database: "unavailable" },
    { status: 503, headers },
  );
}
