import { PageHeader } from "@/components/app/page-header";
import { listHolidays, listHolidayYears } from "@/features/holidays/queries";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { leaveYearsFrom } from "@/lib/years";
import { param, type SearchParams } from "@/lib/url";
import { today } from "@/lib/dates/today";
import { loadSettings } from "@/features/settings/queries";
import { HolidayManager } from "./holiday-manager";

export const metadata = { title: "Holidays" };

export default async function HolidaysPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await authorizePage(policies.manageLeaveSettings);
  const query = await searchParams;
  const settings = await loadSettings();
  const currentYear = Number(today(settings.timezone).slice(0, 4));
  const requested = Number(param(query, "year"));
  const year = Number.isInteger(requested) && requested >= 2000 && requested <= 2100 ? requested : currentYear;
  const [holidays, withHolidays] = await Promise.all([listHolidays(year), listHolidayYears()]);
  const years = leaveYearsFrom(withHolidays.length ? Math.min(...withHolidays) : null, currentYear, year);
  return (
    <>
      <PageHeader title="Holidays" description="Company holidays are not counted as working days in leave requests." />
      <HolidayManager year={year} years={years} currentYear={currentYear} holidays={holidays} />
    </>
  );
}
