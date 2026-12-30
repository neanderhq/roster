import "server-only";
import { db } from "@/lib/db/client";
import { companyLogo } from "@/lib/db/schema";

export const dynamic = "force-dynamic";

/** The company logo. Public, because the sign-in page shows it to people who are not signed in. */
export async function GET(request: Request): Promise<Response> {
  const [logo] = await db().select({ image: companyLogo.image, version: companyLogo.version }).from(companyLogo).limit(1);
  if (!logo) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const current = new URL(request.url).searchParams.get("v") === logo.version;
  return new Response(new Uint8Array(logo.image), {
    headers: {
      "Content-Type": "image/png",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": current ? "public, max-age=31536000, immutable" : "no-cache",
    },
  });
}
