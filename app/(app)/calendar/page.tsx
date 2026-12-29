import Link from "next/link";
import { ChevronLeft, ChevronRight, CalendarDays } from "lucide-react";
import { FilterSelect } from "@/components/app/filters";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { InitialsAvatar } from "@/components/house/initials-avatar";
import { isMonth, shiftMonth } from "@/features/calendar/month";
import { monthAbsences, type CalendarView } from "@/features/calendar/queries";
import { leavePageData } from "@/features/leave/page-data";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { db } from "@/lib/db/client";
import { departments } from "@/lib/db/schema";
import { isWeekend, weekday, type IsoDate } from "@/lib/dates/iso";
import { formatDay } from "@/lib/dates/format";
import { cn } from "@/lib/utils";
import { param, withParams, type SearchParams } from "@/lib/url";

export const metadata = { title: "Calendar" };
// Never cached: the calendar differs per person and must show a change at once.
export const dynamic = "force-dynamic";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dayNumber = (date: IsoDate) => Number(date.slice(8));
const weekdayName = (date: IsoDate) => WEEKDAYS[weekday(date)]!;
const monthTitle = (month: string) => `${MONTH_NAMES[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;

function rangeLabel(start: IsoDate, end: IsoDate, month: string): string {
  const first = start.startsWith(month) ? dayNumber(start) : 1;
  const last = end.startsWith(month) ? dayNumber(end) : Number(`${month}-31`.slice(8));
  const name = MONTH_NAMES[Number(month.slice(5)) - 1]!.slice(0, 3);
  return first === last ? `${first} ${name}` : `${first}–${last} ${name}`;
}

export default async function CalendarPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const viewer = await authorizePage(policies.viewCalendar, "team");
  const params = await searchParams;
  const { today } = await leavePageData();
  const requested = param(params, "month");
  const month = isMonth(requested) ? requested : today.slice(0, 7);
  const dept = param(params, "dept");
  const isHr = viewer.role === "hr_admin";
  const [view, departmentOptions] = await Promise.all([
    monthAbsences(viewer, { month, departmentId: isHr && dept && /^[0-9a-f-]{36}$/i.test(dept) ? dept : undefined }),
    isHr ? db().select({ id: departments.id, name: departments.name }).from(departments).orderBy(departments.name) : Promise.resolve([]),
  ]);

  return (
    <>
      <PageHeader title="Calendar" description={isHr ? "Who is away, company-wide. Approved leave only." : "Who is away on your team. Approved leave only."} />
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Month" className="flex items-center gap-2">
            <Button asChild variant="outline" size="icon">
              <Link href={withParams("/calendar", params, { month: shiftMonth(month, -1) })} aria-label="Previous month">
                <ChevronLeft aria-hidden="true" />
              </Link>
            </Button>
            <h2 className="min-w-36 text-center text-base font-semibold" aria-live="polite">
              {monthTitle(month)}
            </h2>
            <Button asChild variant="outline" size="icon">
              <Link href={withParams("/calendar", params, { month: shiftMonth(month, 1) })} aria-label="Next month">
                <ChevronRight aria-hidden="true" />
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={withParams("/calendar", params, { month: null })}>Today</Link>
            </Button>
          </nav>
          {isHr ? (
            <form method="get" action="/calendar" role="search" aria-label="Filter the calendar" className="flex items-center gap-2 max-sm:w-full">
              <input type="hidden" name="month" value={month} />
              <FilterSelect name="dept" aria-label="Department" defaultValue={dept ?? ""}>
                <option value="">All departments</option>
                {departmentOptions.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </FilterSelect>
              <Button type="submit" variant="outline">
                Apply
              </Button>
            </form>
          ) : null}
        </div>

        {view.people.length === 0 ? (
          <EmptyState icon={CalendarDays} title="No one to show" description="People you work with appear here." />
        ) : (
          <>
            <Grid view={view} />
            <DayList view={view} />
          </>
        )}
      </div>
    </>
  );
}

function Grid({ view }: { view: CalendarView }) {
  const holidays = new Set(view.holidays);
  const shade = (day: IsoDate) => (holidays.has(day) ? "bg-status-pending-bg" : isWeekend(day) ? "bg-muted" : "");
  return (
    <div role="region" aria-label={`Calendar for ${monthTitle(view.month)}`} tabIndex={0} data-table-frame="" className="relative hidden overflow-x-auto sm:block">
      <table className="w-full min-w-max table-fixed border-separate border-spacing-0 text-sm">
        <caption className="sr-only">Approved leave in {monthTitle(view.month)}. Grey columns are weekends, amber columns are company holidays.</caption>
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-10 w-52 text-left">Person</th>
            {view.days.map((day) => (
              <th scope="col" key={day} className={cn("h-12! w-9 px-0! text-center!", shade(day))}>
                <span aria-hidden>{dayNumber(day)}</span>
                <span aria-hidden className="block font-normal text-muted-foreground">
                  {weekdayName(day).slice(0, 1)}
                </span>
                <span className="sr-only">{formatDay(day)}{holidays.has(day) ? ", company holiday" : ""}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {view.people.map((person) => (
            <tr key={person.id}>
              <th scope="row" className="sticky left-0 z-10 w-52 border-t border-(--edge) bg-card py-2 pr-4 pl-6 text-left font-medium">
                <span className="flex items-center gap-3">
                  <InitialsAvatar id={person.id} name={person.name} size="small" />
                  <span className="min-w-0">
                    {person.name}
                    {person.department ? <span className="block text-xs font-normal text-muted-foreground">{person.department}</span> : null}
                  </span>
                </span>
              </th>
              {cells(view, person.absences).map((cell) =>
                cell.kind === "day" ? (
                  <td key={cell.day} className={cn("h-12 border-t border-(--edge) px-0!", shade(cell.day))} />
                ) : (
                  <td key={cell.start} colSpan={cell.span} className="border-t border-(--edge) p-1!">
                    <div
                      role="img"
                      aria-label={`${person.name}: on leave ${rangeLabel(cell.start, cell.end, view.month)}`}
                      className="flex h-8 items-center truncate rounded-md bg-status-info-bg px-2 text-xs font-medium text-status-info-fg"
                    >
                      {cell.span > 2 ? "On leave" : ""}
                    </div>
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Cell = { kind: "day"; day: IsoDate } | { kind: "bar"; start: IsoDate; end: IsoDate; span: number };

/** One table row's cells: a bar for each absence (clipped to the month) and a plain cell for every other day. */
function cells(view: CalendarView, absences: Array<{ start: IsoDate; end: IsoDate }>): Cell[] {
  const result: Cell[] = [];
  let i = 0;
  while (i < view.days.length) {
    const day = view.days[i]!;
    const absence = absences.find((item) => item.start <= day && item.end >= day);
    if (!absence) {
      result.push({ kind: "day", day });
      i += 1;
      continue;
    }
    let span = 0;
    while (i + span < view.days.length && view.days[i + span]! <= absence.end) span += 1;
    result.push({ kind: "bar", start: day, end: view.days[i + span - 1]!, span });
    i += span;
  }
  return result;
}

/** Narrow screens: for each day someone is away, the names. */
function DayList({ view }: { view: CalendarView }) {
  const off = view.days
    .map((day) => ({ day, names: view.people.filter((person) => person.absences.some((item) => item.start <= day && item.end >= day)).map((person) => person.name) }))
    .filter((entry) => entry.names.length > 0);
  return (
    <section aria-label={`Who is away in ${monthTitle(view.month)}`} className="sm:hidden">
      {off.length === 0 ? (
        <EmptyState icon={CalendarDays} title="Nobody is away this month" />
      ) : (
        <ul data-panel="">
          {off.map(({ day, names }) => (
            <li key={day} className="border-t border-(--edge) px-4 py-3 text-sm first:border-t-0">
              <span className="font-medium">{formatDay(day)}:</span> {names.join(", ")}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
