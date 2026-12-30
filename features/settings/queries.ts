import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { cache } from "react";
import { defaultFor, partYear } from "@/lib/allowance";
import { personChoice } from "@/features/directory/choice";
import { db } from "@/lib/db/client";
import { companyLogo, companySettings, staff, user } from "@/lib/db/schema";

/** The single settings row, read once per request. */
export const loadSettings = cache(async () => {
  const [row] = await db().select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  if (!row) throw new Error("company_settings row is missing");
  return row;
});

/** The company's name and the address of its logo, for the side panel and the signed-out pages. */
export const loadCompany = cache(async (): Promise<{ name: string; logo: string | null }> => {
  const [settings, [logo]] = await Promise.all([loadSettings(), db().select({ version: companyLogo.version }).from(companyLogo).limit(1)]);
  return { name: settings.companyName, logo: logo ? `/api/logo?v=${logo.version}` : null };
});

/** Active HR admins, the only valid fallback approvers. */
export async function loadFallbackApproverChoices() {
  return db()
    .select(personChoice)
    .from(staff)
    .innerJoin(user, eq(user.id, staff.userId))
    .where(and(eq(staff.status, "active"), eq(user.role, "hr_admin")))
    .orderBy(asc(user.name));
}

/** What someone without an allowance of their own gets in this leave year. */
export async function companyDefault(year: number): Promise<number> {
  const [row] = await db()
    .select({ defaultAnnualAllowance: companySettings.defaultAnnualAllowance, allowanceHistory: companySettings.allowanceHistory })
    .from(companySettings)
    .where(eq(companySettings.id, 1))
    .limit(1);
  return row ? defaultFor(row, year) : 0;
}

/** The same for one person, whose first year may be part of a year. */
export async function personDefault(staffId: string, year: number): Promise<number> {
  const [[person], days] = await Promise.all([db().select({ startDate: staff.startDate }).from(staff).where(eq(staff.userId, staffId)).limit(1), companyDefault(year)]);
  return partYear(days, year, person?.startDate ?? null);
}

/**
 * How many people a new default would reach in this leave year and the next. Every request
 * saves an allowance for its year first, so nobody counted here has used or asked for days.
 */
export async function defaultReach(year: number): Promise<{ all: number; this: number; next: number }> {
  const missing = (wanted: number) => sql`count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM leave_entitlements e WHERE e.staff_id = s.user_id AND e.year = ${wanted}))::int`;
  const [row] = (await db().execute(sql`
    SELECT count(*)::int AS "all", ${missing(year)} AS "this", ${missing(year + 1)} AS "next"
    FROM staff s WHERE s.status IN ('active', 'invited')
  `)).rows as Array<{ all: number; this: number; next: number }>;
  return row!;
}
