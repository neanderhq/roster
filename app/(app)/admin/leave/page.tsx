import Link from "next/link";
import { DataTable, parsePage, type Column } from "@/components/app/data-table";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { formatRange } from "@/components/balance-breakdown";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { leavePageData } from "@/features/leave/page-data";
import { filterToParams, parseRequestFilter, REQUEST_STATUSES } from "@/features/reports/filter";
import { listCompanyRequests, listPeopleOptions, type CompanyRequestRow } from "@/features/reports/queries";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { db } from "@/lib/db/client";
import { departments } from "@/lib/db/schema";
import { formatInstant } from "@/lib/dates/format";
import { cn } from "@/lib/utils";
import type { SearchParams } from "@/lib/url";
import { CancelLeave } from "./cancel-leave";
import { RecordLeave } from "./record-leave";

export const metadata = { title: "Leave overview" };

const field = "h-9 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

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
  if (filter.statuses) pageParams.status = filter.statuses.join(",");
  const statusValue = (status: string) => filter.statuses?.includes(status as never) ?? false;

  const columns: Column<CompanyRequestRow>[] = [
    {
      key: "person",
      header: "Person",
      primary: true,
      cell: (row) => (
        <Link href={`/admin/balances?person=${row.employeeId}${filter.year ? `&year=${filter.year}` : ""}`} className="font-medium underline-offset-4 hover:underline">
          {row.employeeName}
        </Link>
      ),
    },
    { key: "department", header: "Department", cell: (row) => row.department ?? "—" },
    {
      key: "dates",
      header: "Dates",
      cell: (row) => (
        <Link href={`/leave/${row.id}`} className="underline-offset-4 hover:underline">
          {formatRange(row.startDate, row.endDate)} {row.startDate.slice(0, 4)}
        </Link>
      ),
    },
    { key: "days", numeric: true, header: "Days", cell: (row) => row.workingDays },
    { key: "status", header: "Status", cell: (row) => <StatusBadge status={row.status} /> },
    { key: "decided", header: "Approver or decider", cell: (row) => row.decidedBy || "—" },
    { key: "changed", header: "Last change", cell: (row) => formatInstant(row.updatedAt, timezone) },
    {
      key: "actions",
      header: "Actions",
      cell: (row) =>
        row.status === "approved" ? (
          <CancelLeave requestId={row.id} version={row.version} person={row.employeeName} dates={`${formatRange(row.startDate, row.endDate)} ${row.startDate.slice(0, 4)}`} />
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader
        title="Leave overview"
        description="Every request in the company. Filters live in the address, so you can share a view."
        action={
          <div className="flex flex-wrap gap-2">
            <a href={csv} className={cn(buttonVariants({ variant: "outline" }))}>
              Download CSV
            </a>
            <RecordLeave people={people} />
          </div>
        }
      />
      <div className="flex flex-col gap-4">
        <form method="get" action="/admin/leave" className="flex flex-col gap-4 rounded-xl border bg-card p-6" aria-label="Filter requests">
          <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-6 sm:gap-y-2">
            <legend className="mb-1 text-sm font-medium">Status</legend>
            {REQUEST_STATUSES.map((status) => (
              <label key={status} className="flex items-center gap-2 text-sm capitalize">
                <input type="checkbox" name="status" value={status} defaultChecked={statusValue(status)} />
                {status}
              </label>
            ))}
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
            <label className="flex flex-col gap-1 text-sm">
              Department
              <select name="dept" defaultValue={filter.departmentId ?? ""} className={field}>
                <option value="">All departments</option>
                {departmentOptions.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Person
              <select name="person" defaultValue={filter.personId ?? ""} className={field}>
                <option value="">Everyone</option>
                {people.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              From
              <input type="date" name="from" defaultValue={filter.from ?? ""} className={field} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              To
              <input type="date" name="to" defaultValue={filter.to ?? ""} className={field} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Leave year
              <select name="year" defaultValue={filter.year ? String(filter.year) : ""} className={field}>
                <option value="">All years</option>
                {[currentYear - 1, currentYear, currentYear + 1].map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-end gap-2">
              <button type="submit" className={cn(buttonVariants())}>
                Apply filters
              </button>
              <Link href="/admin/leave" className={cn(buttonVariants({ variant: "outline" }))}>
                Clear
              </Link>
            </div>
          </div>
        </form>

        <dl aria-label="Totals for this filter" className="flex flex-wrap gap-x-6 gap-y-2 rounded-xl bg-muted/50 p-6 text-sm">
          <div>
            <dt className="text-muted-foreground">Requests</dt>
            <dd className="text-lg font-semibold tabular-nums">{totals.count}</dd>
          </div>
          {REQUEST_STATUSES.map((status) => (
            <div key={status}>
              <dt className="text-muted-foreground first-letter:uppercase">{status} days</dt>
              <dd className="text-lg font-semibold tabular-nums">{totals.days[status]}</dd>
            </div>
          ))}
        </dl>

        {rows.length === 0 ? (
          <EmptyState title="No requests match" description="Widen the filters or clear them." />
        ) : (
          <>
            <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} path="/admin/leave" params={pageParams} caption="Leave requests" />
            <Pagination path="/admin/leave" params={pageParams} page={page} total={total} />
          </>
        )}
      </div>
    </>
  );
}
