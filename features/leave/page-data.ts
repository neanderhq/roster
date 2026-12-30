import "server-only";
import { loadHolidayNames } from "@/features/holidays/queries";
import { loadSettings } from "@/features/settings/queries";
import { today as todayIn } from "@/lib/dates/today";
import type { Viewer } from "@/lib/authz/viewer";
import type { IsoDate } from "@/lib/dates/iso";
import { db } from "@/lib/db/client";
import { loadEmployment } from "./core";
import { openLeave } from "./queries";

/** What every leave page needs: the company time zone, today in it, and every holiday's name by date. */
export async function leavePageData(): Promise<{ timezone: string; today: IsoDate; year: number; holidays: Readonly<Record<string, string>> }> {
  const settings = await loadSettings();
  const today = todayIn(settings.timezone);
  const holidays = await loadHolidayNames();
  return { timezone: settings.timezone, today, year: Number(today.slice(0, 4)), holidays };
}

/** What the leave form needs for the person filling it in. */
export async function leaveFormData({ userId, role }: Viewer) {
  const { today, holidays } = await leavePageData();
  const [{ weekdays, startDate }, ownLeave] = await Promise.all([loadEmployment(db(), userId), openLeave(userId, today)]);
  return { today, firstDay: startDate && startDate > today ? startDate : today, holidays, weekdays, ownLeave, chooseManager: role === "hr_admin" ? `/directory/${userId}?open=edit` : undefined };
}
