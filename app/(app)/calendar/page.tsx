import { cookies, headers } from "next/headers";
import { CalendarDays } from "lucide-react";
import { cn } from "@/lib/utils";
import { FilterSelect } from "@/components/app/filters";
import { choices } from "@/components/app/choices";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { SearchInput } from "@/components/app/search-input";
import { Segments } from "@/components/app/segments";
import { Results } from "@/components/app/view";
import { firstDay, isRange, RANGE_COOKIE, rangeDays, RANGES, rangeTitle, rememberedRange, shiftRange, switchRange } from "@/features/calendar/range";
import { timeline } from "@/features/calendar/queries";
import { leavePageData } from "@/features/leave/page-data";
import { loadLeaveDetail } from "@/features/leave/queries";
import { titleWithRequest } from "@/features/leave/title";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { db } from "@/lib/db/client";
import { departments } from "@/lib/db/schema";
import { parseIsoDate, type IsoDate } from "@/lib/dates/iso";
import { param, withParams, type SearchParams } from "@/lib/url";
import { RequestPeek } from "../leave/[requestId]/request-peek";
import { AwayOnly, RememberRange, Steps } from "./controls";
import { Timeline } from "./timeline";

export const generateMetadata = titleWithRequest("Calendar");

/*
 * One row above the table when everything fits: days, search, range. The title then stands on the table.
 * With less room two rows: days and range, then title and search, both ending at the right. On a phone all under each other.
 */
const tools =
  "grid items-center gap-x-4 gap-y-3 [grid-template-areas:'dates''range''title''find'] @min-[560px]:grid-cols-[minmax(0,1fr)_auto] @min-[560px]:[grid-template-areas:'dates_range''title_title''find_find'] @min-[820px]:[grid-template-areas:'dates_range''title_find']";
const wide = "@min-[1060px]:grid-cols-[minmax(0,1fr)_auto_auto] @min-[1060px]:[grid-template-areas:'dates_find_range''title_title_title']";
const wideForHr = "@min-[1260px]:grid-cols-[minmax(0,1fr)_auto_auto] @min-[1260px]:[grid-template-areas:'dates_find_range''title_title_title']";
// Never cached: the calendar differs per person and must show a change at once.
export const dynamic = "force-dynamic";

export default async function CalendarPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const viewer = await authorizePage(policies.viewCalendar, "team");
  const { request: opened, ...params } = await searchParams;
  const { today, timezone } = await leavePageData();

  const chosen = param(params, "range");
  const phone = /Mobi/.test((await headers()).get("user-agent") ?? "");
  const range = isRange(chosen) ? chosen : (rememberedRange((await cookies()).get(RANGE_COOKIE)?.value, viewer.userId) ?? (phone ? "3d" : "1w"));
  const asked = parseIsoDate(param(params, "from"));
  const days = rangeDays(range, asked && asked >= "2000-01-01" && asked <= "2100-12-31" ? asked : today);
  const title = rangeTitle(days[0]!, days.at(-1)!);

  const isHr = viewer.role === "hr_admin";
  const dept = param(params, "dept");
  const q = param(params, "q")?.trim();
  const awayOnly = param(params, "away") === "1";
  const requestId = Array.isArray(opened) ? opened[0] : opened;
  const [view, departmentOptions, detail] = await Promise.all([
    timeline(viewer, { days, departmentId: isHr && dept && /^[0-9a-f-]{36}$/i.test(dept) ? dept : undefined, q, awayOnly }),
    isHr ? db().select({ id: departments.id, name: departments.name }).from(departments).orderBy(departments.name) : [],
    requestId ? loadLeaveDetail(viewer, requestId) : null,
  ]);

  // The current days need no date in the address, so tomorrow the same link shows tomorrow.
  const at = (to: typeof range, start: IsoDate) => withParams("/calendar", params, { range: to, from: start === firstDay(to, today) ? null : start });
  const unit = range === "3d" ? "3 days" : range === "1w" ? "week" : "2 weeks";

  const matching = q ? ` matching “${q}”` : "";
  const heading = view.away === 0 ? `Nobody${matching} is away on these days` : `${view.away} ${view.away === 1 ? "person" : "people"}${matching} away`;

  return (
    <>
      <PageHeader title="Calendar" description={isHr ? "Who is away, company-wide. Approved leave only." : "Who is away on your team. Approved leave only."} />
      {isRange(chosen) ? <RememberRange viewerId={viewer.userId} range={chosen} /> : null}
      <div className="@container pb-3">
        <div className={cn(tools, isHr ? wideForHr : wide)}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 [grid-area:dates]">
            <Steps previous={at(range, shiftRange(range, days[0]!, -1))} today={at(range, firstDay(range, today))} next={at(range, shiftRange(range, days[0]!, 1))} unit={unit} />
            <h2 className="text-base font-semibold whitespace-nowrap tabular-nums" aria-live="polite">{title}</h2>
          </div>
          <div className="min-w-0 [grid-area:range] @min-[560px]:justify-self-end">
            <Segments label="Days to show" items={RANGES.map((item) => ({ href: at(item.id, switchRange(item.id, days, today)), label: item.label, current: item.id === range }))} />
          </div>
          <h2 className="min-w-0 text-base font-semibold break-words [grid-area:title]" aria-live="polite">{heading}</h2>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 [grid-area:find]">
            {isHr ? <FilterSelect param="dept" label="Department" options={choices("All departments", departmentOptions)} /> : null}
            <SearchInput label="Search people" placeholder="Search by name" className="@min-[560px]:w-52" />
            <AwayOnly />
          </div>
        </div>
      </div>
      <Results keep>
        {view.people.length > 0 ? (
          <Timeline key={`${dept}-${q}`} view={view} today={today} title={title} />
        ) : awayOnly ? null : (
          <EmptyState icon={CalendarDays} title={q ? `Nobody matches “${q}”` : "No one to show"} description={q ? "Check the spelling or clear the search." : "People you work with appear here."} />
        )}
      </Results>
      {detail ? <RequestPeek detail={detail} viewerId={viewer.userId} today={today} timezone={timezone} closed={withParams("/calendar", params, {})} /> : null}
    </>
  );
}
