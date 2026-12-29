import "server-only";
import { and, asc, gte, lte } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/lib/db/client";
import { holidays } from "@/lib/db/schema";
import { yearBounds } from "@/lib/dates/leave-year";
import type { IsoDate } from "@/lib/dates/iso";

export type HolidayRow = { id: string; date: IsoDate; name: string; version: number };

export async function listHolidays(year: number): Promise<HolidayRow[]> {
  const { start, end } = yearBounds(year);
  const rows = await db()
    .select({ id: holidays.id, date: holidays.date, name: holidays.name, version: holidays.version })
    .from(holidays)
    .where(and(gte(holidays.date, start), lte(holidays.date, end)))
    .orderBy(asc(holidays.date));
  return rows as HolidayRow[];
}

/** Years that have at least one holiday, for the year switcher. */
export async function listHolidayYears(): Promise<number[]> {
  const rows = await db().selectDistinct({ date: holidays.date }).from(holidays);
  return [...new Set(rows.map((row) => Number(row.date.slice(0, 4))))].sort((a, b) => a - b);
}

/** Every holiday's name by its date, read once per request. */
export const loadHolidayNames = cache(async (): Promise<Readonly<Record<string, string>>> => {
  const rows = await db().select({ date: holidays.date, name: holidays.name }).from(holidays).orderBy(asc(holidays.date));
  return Object.fromEntries(rows.map((row) => [row.date, row.name]));
});

/**
 * Every holiday as a set of dates, read once per request (React `cache`), never shared
 * across requests, so an edit is visible on the next request.
 */
export const loadHolidaySet = cache(async (): Promise<ReadonlySet<IsoDate>> => {
  return new Set(Object.keys(await loadHolidayNames()) as IsoDate[]);
});
