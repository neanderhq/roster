import Link from "next/link";
import { Users } from "lucide-react";
import { InitialsAvatar } from "@/components/house/initials-avatar";
import { DataTable, parsePage, parseSort, type Column } from "@/components/app/data-table";
import { EmptyState } from "@/components/app/empty-state";
import { Results } from "@/components/app/view";
import { Segments } from "@/components/app/segments";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { PersonStatusBadge } from "@/components/app/person-status-badge";
import { DIRECTORY_SORT_KEYS, loadDirectoryFilters, loadOrg, searchDirectory, type DirectoryRow } from "@/features/directory/queries";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { param, withParams, type SearchParams } from "@/lib/url";
import { OrgChart } from "./org-chart";
import { DirectoryFilters } from "./directory-filters";

export const metadata = { title: "Directory" };

export default async function DirectoryPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const viewer = await authorizePage(policies.viewDirectory);
  const params = await searchParams;
  const term = param(params, "q")?.trim();
  const isHr = viewer.role === "hr_admin";
  const includeDeactivated = param(params, "includeDeactivated") === "1" && policies.viewDeactivatedStaff.check(viewer);
  const sort = parseSort(params, DIRECTORY_SORT_KEYS, { key: "name", dir: "asc" });
  const page = parsePage(params);
  const views = (
    <Segments
      label="Directory view"
      items={[
        { href: withParams("/directory", params, { view: null, person: null }), label: "List", current: param(params, "view") !== "chart" },
        { href: withParams("/directory", params, { view: "chart", page: null, manager: null, includeDeactivated: null }), label: "Org chart", current: param(params, "view") === "chart" },
      ]}
    />
  );
  if (param(params, "view") === "chart") {
    const [people, filters] = await Promise.all([loadOrg(viewer), loadDirectoryFilters()]);
    const dept = param(params, "dept");
    return (
      <>
        <PageHeader title="Directory" description="Find people, their teams and their contact details." />
        <DirectoryFilters departments={filters.departments} views={views} />
        <Results>
          <OrgChart people={people} term={term ?? ""} person={param(params, "person")} departmentId={filters.departments.some((item) => item.id === dept) ? dept : undefined} />
        </Results>
      </>
    );
  }
  const [{ rows, total, hasTitles }, filters] = await Promise.all([
    searchDirectory(viewer, {
      q: term,
      departmentId: param(params, "dept"),
      managerId: param(params, "manager"),
      includeDeactivated,
      sort,
      page,
    }),
    loadDirectoryFilters(),
  ]);

  const columns: Column<DirectoryRow>[] = [
    {
      key: "name",
      header: "Name",
      sortable: true,
      primary: true,
      cell: (row) => (
        <span className="flex items-center gap-3">
          <InitialsAvatar id={row.id} name={row.name} size="small" />
          <Link prefetch={false} href={`/directory/${row.id}`} className="font-medium underline-offset-4 hover:underline">
            {row.name}
          </Link>
        </span>
      ),
    },
    { key: "email", header: "Email", cell: (row) => row.email },
    ...(hasTitles ? [{ key: "title", header: "Title", sortable: true, cell: (row: DirectoryRow) => row.title ?? "—" }] : []),
    { key: "department", header: "Department", sortable: true, cell: (row) => row.department ?? "—" },
    { key: "manager", header: "Manager", cell: (row) => row.manager ?? "—" },
  ];
  if (isHr) {
    columns.push({ key: "status", header: "Status", cell: (row) => <PersonStatusBadge status={row.status!} /> });
  }

  return (
    <>
      <PageHeader title="Directory" description="Find people, their teams and their contact details." />
      <DirectoryFilters departments={filters.departments} managers={filters.managers} canIncludeDeactivated={isHr} views={views} />
      <Results>
        {rows.length === 0 ? (
          <EmptyState
            icon={Users}
            title={term ? `No one matches '${term}'` : "No one matches"}
            description="Try a different search or clear the filters."
          />
        ) : (
          <>
            <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} path="/directory" params={params} sort={sort} caption="Directory" />
            <Pagination path="/directory" params={params} page={page} total={total} />
          </>
        )}
      </Results>
    </>
  );
}
