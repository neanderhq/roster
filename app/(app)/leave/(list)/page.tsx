import { Fragment } from "react";
import Link from "next/link";
import { TreePalm } from "lucide-react";
import { DataTable, type Column } from "@/components/app/data-table";
import { EmptyState } from "@/components/app/empty-state";
import { Results } from "@/components/app/view";
import { PageHeader } from "@/components/app/page-header";
import { FilterYear } from "@/components/app/filters";
import { Segments } from "@/components/app/segments";
import { PanelEnter } from "@/components/house/motion";
import { formatDates } from "@/components/balance-breakdown";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { leavePageData } from "@/features/leave/page-data";
import { LEAVE_TABS, leaveYears, listMyLeave, parseTab, type LeaveListRow } from "@/features/leave/queries";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { KIND_SHORT } from "@/lib/leave-kinds";
import { formatInstant } from "@/lib/dates/format";
import { leaveYearsFrom, pickYear, startYear } from "@/lib/years";
import { param, withParams, type SearchParams } from "@/lib/url";

export const metadata = { title: "My leave" };

// A file download, not a page.
const HISTORY_CSV = "/api/exports/my-history";

export default async function MyLeavePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const viewer = await authorizePage(policies.submitOwnLeave);
  const params = await searchParams;
  const { today, year: currentYear, timezone } = await leavePageData();
  const tab = parseTab(param(params, "tab"));
  const years = await leaveYears(viewer.userId, today);
  const start = startYear(years.map((item) => item.year), currentYear);
  const year = pickYear(param(params, "year"), currentYear, start);
  const rows = await listMyLeave(viewer.userId, { tab, year, today });
  // Leave that lies ahead in a year this page does not show, such as a request just made for next year.
  const elsewhere = years.filter((item) => item.year !== year && item.ahead > 0);

  const columns: Column<LeaveListRow>[] = [
    {
      key: "dates",
      header: "Dates",
      primary: true,
      cell: (row) => (
        <Link prefetch={false} href={`/leave/${row.id}`} className="font-medium underline-offset-4 hover:underline">
          {formatDates(row)}
        </Link>
      ),
    },
    { key: "kind", header: "Kind", cell: (row) => KIND_SHORT[row.kind] },
    { key: "days", numeric: true, header: "Days", cell: (row) => row.workingDays },
    { key: "status", header: "Status", cell: (row) => <StatusBadge status={row.status} /> },
    {
      key: "edit",
      header: "Edit",
      cell: (row) =>
        row.status === "pending" || (row.status === "approved" && row.startDate > today) ? (
          <Link prefetch={false} href={`/leave/${row.id}/edit`} aria-label={`Edit leave ${formatDates(row)}`} className="font-medium underline-offset-4 hover:underline">
            Edit
          </Link>
        ) : (
          "—"
        ),
    },
    { key: "changed", header: "Last change", cell: (row) => formatInstant(row.updatedAt, timezone) },
  ];

  return (
    <>
      <PageHeader
        title="My leave"
        description="Your requests and their status."
        action={
          <>
            <Button asChild variant="outline">
              <a href={HISTORY_CSV}>Download CSV</a>
            </Button>
            <Button asChild>
              <Link href="/leave/new" prefetch>Request leave</Link>
            </Button>
          </>
        }
      />
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segments
            label="Filter by status"
            items={LEAVE_TABS.map((item) => ({ href: withParams("/leave", params, { tab: item.id === "all" ? null : item.id }), label: item.label, current: item.id === tab }))}
          />
          <FilterYear years={leaveYearsFrom(years.at(-1)?.year ?? null, currentYear, year)} current={currentYear} start={start} />
        </div>
        {elsewhere.length > 0 ? (
          <p className="text-sm text-muted-foreground">
            You also have{" "}
            {elsewhere.map((item, index) => (
              <Fragment key={item.year}>
                {index > 0 ? " and " : null}
                <Link href={`/leave?year=${item.year}`} className="font-medium text-foreground underline underline-offset-4">
                  {item.ahead} {item.ahead === 1 ? "request" : "requests"} in {item.year}
                </Link>
              </Fragment>
            ))}
            .
          </p>
        ) : null}
        <Results>
          <PanelEnter order={LEAVE_TABS.findIndex((item) => item.id === tab)}>
            {rows.length === 0 ? (
              <EmptyState
                icon={TreePalm}
                title="No leave here"
                description={tab === "all" ? `You have no requests for ${year}.` : "Nothing matches this filter."}
              />
            ) : (
              <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} path="/leave" params={params} caption={`Leave requests for ${year}`} />
            )}
          </PanelEnter>
        </Results>
      </div>
    </>
  );
}
