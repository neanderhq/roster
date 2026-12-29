import Link from "next/link";
import { InitialsAvatar } from "@/components/house/initials-avatar";
import { DataTable, parsePage, type Column } from "@/components/app/data-table";
import { FilterCheck, FilterDate, FilterSelect } from "@/components/app/filters";
import { Totals } from "@/components/app/panel";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { formatRange } from "@/components/balance-breakdown";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { leavePageData } from "@/features/leave/page-data";
import { filterToParams, parseRequestFilter, REQUEST_STATUSES } from "@/features/reports/filter";
import { listCompanyRequests, listPeopleOptions, type CompanyRequestRow } from "@/features/reports/queries";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { db } from "@/lib/db/client";
import { departments } from "@/lib/db/schema";
import { formatInstant } from "@/lib/dates/format";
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
  if (filter.statuses) pageParams.status = filter.statuses.join(",");
  const statusValue = (status: string) => filter.statuses?.includes(status as never) ?? false;

  const columns: Column<CompanyRequestRow>[] = [
    {
      key: "person",
      header: "Person",
      primary: true,
      cell: (row) => (
        <span className="flex items-center gap-3">
          <InitialsAvatar id={row.employeeId} name={row.employeeName} size="small" />
          <Link href={`/admin/balances?person=${row.employeeId}${filter.year ? `&year=${filter.year}` : ""}`} className="font-medium underline-offset-4 hover:underline">
            {row.employeeName}
          </Link>
        </span>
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
          <>
            <Button asChild variant="outline">
              <a href={csv}>Download CSV</a>
            </Button>
            <RecordLeave people={people} />
          </>
        }
      />
      <div className="flex flex-col gap-4">
        <form method="get" action="/admin/leave" role="search" aria-label="Filter requests" className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <FilterSelect name="dept" aria-label="Department" defaultValue={filter.departmentId ?? ""}>
              <option value="">All departments</option>
              {departmentOptions.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </FilterSelect>
            <FilterSelect name="person" aria-label="Person" defaultValue={filter.personId ?? ""}>
              <option value="">Everyone</option>
              {people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </FilterSelect>
            <FilterSelect name="year" aria-label="Leave year" defaultValue={filter.year ? String(filter.year) : ""}>
              <option value="">All years</option>
              {[currentYear - 1, currentYear, currentYear + 1].map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </FilterSelect>
            <FilterDate name="from" label="From" defaultValue={filter.from ?? ""} />
            <FilterDate name="to" label="To" defaultValue={filter.to ?? ""} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <fieldset className="flex flex-wrap items-center gap-x-5">
              <legend className="sr-only">Status</legend>
              {REQUEST_STATUSES.map((status) => (
                <FilterCheck key={status} name="status" value={status} defaultChecked={statusValue(status)}>
                  {status}
                </FilterCheck>
              ))}
            </fieldset>
            <div className="flex items-center gap-2">
              <Button asChild variant="ghost">
                <Link href="/admin/leave">Clear</Link>
              </Button>
              <Button type="submit" variant="outline">
                Apply filters
              </Button>
            </div>
          </div>
        </form>

        <Totals
          label="Totals for this filter"
          items={[{ label: "Requests", value: totals.count }, ...REQUEST_STATUSES.map((status) => ({ label: `${status} days`, value: totals.days[status] }))]}
        />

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
