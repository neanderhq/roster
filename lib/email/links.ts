import { requireAppUrl } from "../env";

/** Builds an absolute link from APP_URL only; never from request headers. */
export function appLink(path: string, params: Record<string, string> = {}): string {
  const base = requireAppUrl();
  const url = new URL(path.startsWith("/") ? path : `/${path}`, `${base}/`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}
