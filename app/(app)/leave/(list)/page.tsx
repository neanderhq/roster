import Link from "next/link";
import { DataTable, type Column } from "@/components/app/data-table";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { formatRange } from "@/components/balance-breakdown";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { leavePageData } from "@/features/leave/page-data";
import { LEAVE_TABS, leaveYears, listMyLeave, parseTab, type LeaveListRow } from "@/features/leave/queries";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { formatInstant } from "@/lib/dates/format";
import { cn } from "@/lib/utils";
import { param, withParams, type SearchParams } from "@/lib/url";

export const metadata = { title: "My leave" };

// A file download, not a page.
const HISTORY_CSV = "/api/exports/my-history";

export default async function MyLeavePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const viewer = await authorizePage(policies.submitOwnLeave);
  const params = await searchParams;
  const { today, year: currentYear, timezone } = await leavePageData();
  const tab = parseTab(param(params, "tab"));
  const requested = Number(param(params, "year"));
  const year = Number.isInteger(requested) && requested >= 2000 && requested <= 2100 ? requested : currentYear;
  const [rows, years] = await Promise.all([listMyLeave(viewer.userId, { tab, year, today }), leaveYears(viewer.userId, currentYear)]);

  const columns: Column<LeaveListRow>[] = [
    {
      key: "dates",
      header: "Dates",
      primary: true,
      cell: (row) => (
        <Link href={`/leave/${row.id}`} className="font-medium underline-offset-4 hover:underline">
          {formatRange(row.startDate, row.endDate)} {row.startDate.slice(0, 4)}
        </Link>
      ),
    },
    { key: "days", numeric: true, header: "Days", cell: (row) => row.workingDays },
    { key: "status", header: "Status", cell: (row) => <StatusBadge status={row.status} /> },
    { key: "changed", header: "Last change", cell: (row) => formatInstant(row.updatedAt, timezone) },
  ];
  const link = "rounded-md px-3 py-1.5 text-sm font-medium hover:bg-accent aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground";

  return (
    <>
      <PageHeader
        title="My leave"
        description="Your requests and their status."
        action={
          <div className="flex flex-wrap gap-2">
            <a href={HISTORY_CSV} className={cn(buttonVariants({ variant: "outline" }))}>
              Download CSV
            </a>
            <Link href="/leave/new" className={cn(buttonVariants())}>
              Request leave
            </Link>
          </div>
        }
      />
      <div className="flex flex-col gap-4">
        <nav aria-label="Filter by status" className="flex flex-wrap gap-x-1 gap-y-3 sm:gap-y-1">
          {LEAVE_TABS.map((item) => (
            <Link key={item.id} href={withParams("/leave", params, { tab: item.id === "all" ? null : item.id })} aria-current={item.id === tab ? "page" : undefined} className={link}>
              {item.label}
            </Link>
          ))}
        </nav>
        <nav aria-label="Filter by year" className="flex flex-wrap gap-x-1 gap-y-3 sm:gap-y-1">
          {years.map((item) => (
            <Link key={item} href={withParams("/leave", params, { year: item === currentYear ? null : String(item) })} aria-current={item === year ? "page" : undefined} className={link}>
              {item}
            </Link>
          ))}
        </nav>
        {rows.length === 0 ? (
          <EmptyState
            title="No leave here"
            description={tab === "all" ? `You have no requests for ${year}.` : "Nothing matches this filter."}
            action={
              <Link href="/leave/new" className={cn(buttonVariants())}>
                Request leave
              </Link>
            }
          />
        ) : (
          <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} path="/leave" params={params} caption={`Leave requests for ${year}`} />
        )}
      </div>
    </>
  );
}
