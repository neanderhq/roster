import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { buttonVariants } from "@/components/ui/button";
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

  const nav = cn(buttonVariants({ variant: "outline", size: "sm" }), "max-sm:min-h-11 max-sm:min-w-11");
  return (
    <>
      <PageHeader title="Calendar" description={isHr ? "Who is away, company-wide. Approved leave only." : "Who is away on your team. Approved leave only."} />
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <nav aria-label="Month" className="flex items-center gap-2">
            <Link href={withParams("/calendar", params, { month: shiftMonth(month, -1) })} className={nav} aria-label="Previous month">
              ‹
            </Link>
            <h2 className="min-w-40 text-center text-base font-semibold" aria-live="polite">
              {monthTitle(month)}
            </h2>
            <Link href={withParams("/calendar", params, { month: shiftMonth(month, 1) })} className={nav} aria-label="Next month">
              ›
            </Link>
            <Link href={withParams("/calendar", params, { month: null })} className={nav}>
              Today
            </Link>
          </nav>
          {isHr ? (
            <form method="get" action="/calendar" className="flex items-end gap-2">
              <input type="hidden" name="month" value={month} />
              <label className="flex flex-col gap-1 text-sm">
                Department
                <select
                  name="dept"
                  defaultValue={dept ?? ""}
                  className="h-9 max-sm:min-h-11 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <option value="">All departments</option>
                  {departmentOptions.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className={nav}>
                Apply
              </button>
            </form>
          ) : null}
        </div>

        {view.people.length === 0 ? (
          <EmptyState title="No one to show" description="People you work with appear here." />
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
    <div role="region" aria-label={`Calendar for ${monthTitle(view.month)}`} tabIndex={0} className="relative hidden overflow-x-auto rounded-xl border sm:block">
      <table className="min-w-max table-fixed border-collapse text-sm">
        <caption className="sr-only">Approved leave in {monthTitle(view.month)}. Grey columns are weekends, amber columns are company holidays.</caption>
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-10 w-44 bg-background px-2 py-2 text-left font-medium">Person</th>
            {view.days.map((day) => (
              <th scope="col" key={day} className={cn("w-9 px-0 py-2 text-center text-xs font-medium", shade(day))}>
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
              <th scope="row" className="sticky left-0 z-10 w-44 bg-background px-2 py-2 text-left font-medium">
                {person.name}
                {person.department ? <span className="block text-xs font-normal text-muted-foreground">{person.department}</span> : null}
              </th>
              {cells(view, person.absences).map((cell) =>
                cell.kind === "day" ? (
                  <td key={cell.day} className={cn("h-12 border-t px-0", shade(cell.day))} />
                ) : (
                  <td key={cell.start} colSpan={cell.span} className="border-t p-1">
                    <div
                      role="img"
                      aria-label={`${person.name}: on leave ${rangeLabel(cell.start, cell.end, view.month)}`}
                      className="flex h-8 items-center truncate rounded-md bg-primary px-2 text-xs font-medium text-primary-foreground"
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
        <p className="text-sm text-muted-foreground">Nobody is away this month.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {off.map(({ day, names }) => (
            <li key={day} className="rounded-lg border p-3 text-sm">
              <span className="font-medium">{formatDay(day)}:</span> {names.join(", ")}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
