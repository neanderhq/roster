import "server-only";
import { loadHolidaySet } from "@/features/holidays/queries";
import { loadSettings } from "@/features/settings/queries";
import { today as todayIn } from "@/lib/dates/today";
import type { IsoDate } from "@/lib/dates/iso";

/** What every leave page needs: the company time zone, today in it, and the holiday dates. */
export async function leavePageData(): Promise<{ timezone: string; today: IsoDate; year: number; holidays: IsoDate[] }> {
  const settings = await loadSettings();
  const today = todayIn(settings.timezone);
  const holidays = [...(await loadHolidaySet())].sort();
  return { timezone: settings.timezone, today, year: Number(today.slice(0, 4)), holidays };
}
