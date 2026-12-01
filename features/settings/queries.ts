import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/lib/db/client";
import { companySettings, staff, user } from "@/lib/db/schema";

/** The single settings row, read once per request. */
export const loadSettings = cache(async () => {
  const [row] = await db().select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  if (!row) throw new Error("company_settings row is missing");
  return row;
});

/** Active HR admins, the only valid fallback approvers. */
export async function loadFallbackApproverChoices() {
  return db()
    .select({ id: user.id, name: user.name })
    .from(staff)
    .innerJoin(user, eq(user.id, staff.userId))
    .where(and(eq(staff.status, "active"), eq(user.role, "hr_admin")))
    .orderBy(asc(user.name));
}
