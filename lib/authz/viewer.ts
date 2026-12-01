import "server-only";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getClock } from "../clock";
import { db } from "../db/client";
import { staff } from "../db/schema";
import { getAuth } from "../auth/server";
import { isRole, type Role } from "../auth/permissions";

export type Viewer = { userId: string; role: Role; email: string; name: string };

/**
 * The signed-in, active person, or null. Null covers: no session, an expired session,
 * a banned user (unless the ban has lapsed) and any staff status other than `active`.
 */
export async function getViewerFromHeaders(requestHeaders: Headers): Promise<Viewer | null> {
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  if (!session) return null;
  const { user } = session;
  const banExpires = user.banExpires ? new Date(user.banExpires) : null;
  if (user.banned && (!banExpires || banExpires > getClock().now())) return null;
  if (!isRole(user.role)) return null;
  const [row] = await db().select({ status: staff.status }).from(staff).where(eq(staff.userId, user.id)).limit(1);
  if (row?.status !== "active") return null;
  return { userId: user.id, role: user.role, email: user.email, name: user.name };
}

export async function getViewer(): Promise<Viewer | null> {
  return getViewerFromHeaders(await headers());
}

export async function requireUser(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in");
  return viewer;
}

/** Temporary: Phase 4 replaces this with policies. Anyone else gets a 404, not a hint. */
export async function requireRole(role: Role): Promise<Viewer> {
  const viewer = await requireUser();
  if (viewer.role !== role) {
    const { notFound } = await import("next/navigation");
    notFound();
  }
  return viewer;
}
