import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_EXACT = new Set(["/sign-in", "/setup", "/forgot-password", "/reset-password", "/api/publisher-setup", "/api/health", "/api/logo", "/api/db", "/ready"]);
const PUBLIC_PREFIXES = ["/invite/", "/api/auth/", "/api/jobs/", "/_next/"];

function isPublic(pathname: string): boolean {
  if (PUBLIC_EXACT.has(pathname)) return true;
  if (PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return true;
  // The E2E mailbox exists only when the local-origin test gate is on.
  if (pathname === "/api/test/mailbox") return process.env.ROSTER_ALLOW_FIXED_CLOCK === "1";
  // /dev/ui is a design gallery: public only when explicitly enabled.
  if (pathname === "/dev/ui" || pathname.startsWith("/dev/ui/")) return process.env.ENABLE_DEV_UI === "1";
  // Static files (fonts, icons) have an extension and no session.
  return /\.[a-z0-9]+$/i.test(pathname) && !pathname.startsWith("/api/");
}

function contentSecurityPolicy(nonce: string): string {
  const development = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    // UI primitives position popovers with style attributes, which a nonce cannot cover.
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/**
 * Cookie presence only, no database call: the real check is `getViewer()` in each page,
 * action and route. This just keeps anonymous visitors out of the app shell.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (!isPublic(pathname) && !getSessionCookie(request)) {
    const target = new URL("/sign-in", request.url);
    if (pathname !== "/") target.searchParams.set("next", pathname + search);
    return NextResponse.redirect(target);
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = contentSecurityPolicy(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: [{ source: "/((?!_next/static|_next/image|favicon.ico).*)" }],
};
