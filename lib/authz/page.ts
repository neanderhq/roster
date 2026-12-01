import "server-only";
import { notFound } from "next/navigation";
import type { Policy } from "./policies";
import { requireUser, type Viewer } from "./viewer";

/** Page loaders call this first: signed in, then the policy, else the shared 404 page. */
export async function authorizePage(policy: Policy<void>): Promise<Viewer>;
export async function authorizePage<C>(policy: Policy<C>, context: C): Promise<Viewer>;
export async function authorizePage<C>(policy: Policy<C>, context?: C): Promise<Viewer> {
  const viewer = await requireUser();
  if (!policy.check(viewer, context as C)) notFound();
  return viewer;
}
