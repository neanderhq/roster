import Link from "next/link";
import { InitialsAvatar } from "@/components/house/initials-avatar";
import { DataTable, parsePage, type Column } from "@/components/app/data-table";
import { choices, statusChoices } from "@/components/app/choices";
import { Results } from "@/components/app/view";
import { ClearFilters, FilterDate, FilterMany, FilterSelect } from "@/components/app/filters";
import { SummaryNumbers } from "@/components/house/summary-numbers";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { formatDates } from "@/components/balance-breakdown";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { leavePageData } from "@/features/leave/page-data";
import { filterToParams, parseRequestFilter, REQUEST_STATUSES, type RequestStatus } from "@/features/reports/filter";
import { listCompanyRequests, listPeopleOptions, type CompanyRequestRow } from "@/features/reports/queries";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { db } from "@/lib/db/client";
import { departments } from "@/lib/db/schema";
import { KIND_SHORT, kindChoices } from "@/lib/leave-kinds";
import { formatInstantDay } from "@/lib/dates/format";
import type { SearchParams } from "@/lib/url";
import { CancelLeave } from "./cancel-leave";
import { RecordLeave } from "./record-leave";

export const metadata = { title: "Leave overview" };

const all = (params: SearchParams) => (key: string): string[] => {
  const value = params[key];
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
};

export default async function CompanyLeavePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const viewer = await authorizePage(policies.exportCompanyReports);
  const params = await searchParams;
  const { timezone, year: currentYear } = await leavePageData();
  const filter = parseRequestFilter(all(params));
  const page = parsePage(params);
  const [{ rows, total, totals }, people, departmentOptions] = await Promise.all([
    listCompanyRequests(viewer, filter, { page }),
    listPeopleOptions(viewer),
    db().select({ id: departments.id, name: departments.name }).from(departments).orderBy(departments.name),
  ]);
  const query = filterToParams(filter);
  const csv = `/api/exports/requests${query.size ? `?${query}` : ""}`;
  // Pagination links carry several statuses as one comma-separated value.
  const pageParams: SearchParams = Object.fromEntries(query.entries());
  if (filter.kinds) pageParams.kind = filter.kinds.join(",");
  if (filter.statuses) pageParams.status = filter.statuses.join(",");

  const columns: Column<CompanyRequestRow>[] = [
    {
      key: "person",
      header: "Person",
      primary: true,
      cell: (row) => (
        <span className="flex items-center gap-3">
          <InitialsAvatar id={row.employeeId} name={row.employeeName} size="small" />
          <span className="flex min-w-0 flex-col">
            <Link prefetch={false} href={`/admin/balances?person=${row.employeeId}${filter.year ? `&year=${filter.year}` : ""}`} className="font-medium underline-offset-4 hover:underline">
              {row.employeeName}
            </Link>
            <span className="text-xs font-normal text-muted-foreground">{row.department ?? "No department"}</span>
          </span>
        </span>
      ),
    },
    {
      key: "dates",
      header: "Dates",
      cell: (row) => (
        <Link prefetch={false} href={`/leave/${row.id}`} className="underline-offset-4 hover:underline">
          {formatDates(row)}
        </Link>
      ),
    },
    { key: "kind", header: "Kind", cell: (row) => KIND_SHORT[row.kind] },
    { key: "days", numeric: true, header: "Days", cell: (row) => row.workingDays },
    { key: "status", header: "Status", cell: (row) => <StatusBadge status={row.status} /> },
    { key: "decided", header: "Approver", cell: (row) => <span className="inline-block min-w-28 whitespace-normal">{row.decidedBy || "—"}</span> },
    { key: "changed", header: "Last change", cell: (row) => formatInstantDay(row.updatedAt, timezone) },
    {
      key: "actions",
      header: "Actions",
      cell: (row) =>
        row.status === "approved" ? (
          <CancelLeave requestId={row.id} version={row.version} person={row.employeeName} dates={formatDates(row)} />
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader
        title="Leave overview"
        description="Every request in the company."
        action={
          <>
            <Button asChild variant="outline">
              <a href={csv}>Download CSV</a>
            </Button>
            <RecordLeave people={people} />
          </>
        }
      />
      <div className="flex flex-col gap-4">
        <div role="search" aria-label="Filter requests" className="flex flex-wrap items-center gap-2">
          <FilterMany param="status" label="Status" all="All statuses" many="statuses" options={statusChoices(REQUEST_STATUSES)} />
          <FilterMany param="kind" label="Kind" all="All kinds" many="kinds" options={kindChoices} />
          <FilterSelect param="dept" label="Department" options={choices("All departments", departmentOptions)} />
          <FilterSelect param="person" label="Person" options={choices("Everyone", people)} />
          <FilterSelect
            param="year"
            label="Leave year"
            options={[{ value: "", label: "All years" }, ...[currentYear - 1, currentYear, currentYear + 1].map((year) => ({ value: String(year), label: String(year) }))]}
          />
          <FilterDate param="from" label="From" />
          <FilterDate param="to" label="To" />
          <ClearFilters params={["dept", "person", "year", "from", "to", "status", "kind"]} />
        </div>

        <Results className="flex flex-col gap-4">
          <SummaryNumbers
            label="Totals for this filter"
            items={[{ label: "Requests", value: totals.count }, ...statusChoices(REQUEST_STATUSES).map(({ value, label }) => ({ label, value: totals.days[value as RequestStatus], unit: totals.days[value as RequestStatus] === 1 ? "day" : "days" }))]}
          />

          {rows.length === 0 ? (
            <EmptyState title="No requests match" description="Widen the filters or clear them." />
          ) : (
            <>
              <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} path="/admin/leave" params={pageParams} caption="Leave requests" />
              <Pagination path="/admin/leave" params={pageParams} page={page} total={total} />
            </>
          )}
        </Results>
      </div>
    </>
  );
}
