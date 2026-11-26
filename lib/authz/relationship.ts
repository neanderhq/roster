import "server-only";
import { cache } from "react";
import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { staff } from "../db/schema";
import type { Viewer } from "./viewer";

export type Relationship = "self" | "direct_report" | "unrelated";

const managerOf = cache(async (personId: string): Promise<string | null> => {
  const [row] = await db().select({ managerId: staff.managerId }).from(staff).where(eq(staff.userId, personId)).limit(1);
  return row?.managerId ?? null;
});

/** How `personId` relates to the viewer. Memoized per request, so one page asks the database once per person. */
export async function relationTo(viewer: Pick<Viewer, "userId">, personId: string): Promise<Relationship> {
  if (viewer.userId === personId) return "self";
  return (await managerOf(personId)) === viewer.userId ? "direct_report" : "unrelated";
}
