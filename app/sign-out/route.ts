import "server-only";
import { getEnv } from "@/lib/env";
import { getAuth } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

/** POST only. Ends the session, clears the cookie and goes back to the sign-in page. */
export async function POST(request: Request): Promise<Response> {
  const { APP_URL } = getEnv();
  const origin = request.headers.get("origin");
  // Refuse cross-site form posts: a sign-out is cheap but should not be forceable.
  if (origin && APP_URL && origin !== APP_URL) return new Response(null, { status: 403 });

  const result = await getAuth().api.signOut({ headers: request.headers, asResponse: true });
  const response = new Response(null, {
    status: 303,
    headers: { Location: new URL("/sign-in", APP_URL ?? request.url).toString() },
  });
  for (const cookie of result.headers.getSetCookie()) response.headers.append("Set-Cookie", cookie);
  return response;
}
