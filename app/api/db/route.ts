import { query } from "../../../lib/db/client";

export const runtime = "nodejs";

export async function GET() {
  try {
    await query("SELECT $1::text", ["connected"]);
    return Response.json({ status: "ok", database: "connected" });
  } catch {
    return Response.json(
      { status: "unavailable", database: "unavailable" },
      { status: 503 },
    );
  }
}
