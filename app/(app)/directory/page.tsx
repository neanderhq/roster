import Link from "next/link";
import { Users } from "lucide-react";
import { PersonAvatar } from "@/components/app/person-avatar";
import { DataTable, parsePage, parseSort, type Column } from "@/components/app/data-table";
import { EmptyState } from "@/components/app/empty-state";
import { Results } from "@/components/app/view";
import { Segments } from "@/components/app/segments";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { PersonStatusBadge } from "@/components/app/person-status-badge";
import { DIRECTORY_SORT_KEYS, HR_SORT_KEYS, loadDirectoryFilters, loadOrg, searchDirectory, type DirectoryRow } from "@/features/directory/queries";
import { ROLE_LABELS } from "@/features/nav";
import { loadInviteOptions } from "@/features/staff/queries";
import type { Role } from "@/lib/auth/permissions";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { param, withParams, type SearchParams } from "@/lib/url";
import { OrgChart } from "./org-chart";
import { DirectoryFilters } from "./directory-filters";
import { InviteSheet } from "./invite-sheet";
import { PeopleImport } from "./people-import";

export const metadata = { title: "Directory" };

export default async function DirectoryPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const viewer = await authorizePage(policies.viewDirectory);
  const params = await searchParams;
  const term = param(params, "q")?.trim();
  const isHr = viewer.role === "hr_admin";
  // An older address says includeDeactivated=1.
  const status = param(params, "status") ?? (param(params, "includeDeactivated") === "1" ? "all" : undefined);
  const sort = parseSort(params, isHr ? HR_SORT_KEYS : DIRECTORY_SORT_KEYS, { key: "name", dir: "asc" });
  const page = parsePage(params);
  const views = (
    <Segments
      label="Directory view"
      items={[
        { href: withParams("/directory", params, { view: null, person: null }), label: "List", current: param(params, "view") !== "chart" },
        { href: withParams("/directory", params, { view: "chart", page: null, manager: null, role: null, status: null, includeDeactivated: null }), label: "Org chart", current: param(params, "view") === "chart" },
      ]}
    />
  );
  const canManage = policies.manageStaff.check(viewer);
  const options = canManage ? await loadInviteOptions() : null;
  const header = (
    <PageHeader
      title="Directory"
      description="Find people, their teams and their contact details."
      action={
        options ? (
          <>
            <PeopleImport />
            <InviteSheet departments={options.departments} managers={options.managers} />
          </>
        ) : undefined
      }
    />
  );
  if (param(params, "view") === "chart") {
    const [people, filters] = await Promise.all([loadOrg(viewer), loadDirectoryFilters()]);
    const dept = param(params, "dept");
    return (
      <>
        {header}
        <DirectoryFilters departments={filters.departments} hr={isHr} views={views} />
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
      role: param(params, "role"),
      status,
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
          <PersonAvatar id={row.id} name={row.name} size="small" />
          <Link prefetch={false} scroll={false} href={`/directory/${row.id}`} className="font-medium underline-offset-4 hover:underline">
            {row.name}
          </Link>
        </span>
      ),
    },
    { key: "email", header: "Email", sortable: isHr, cell: (row) => row.email },
    ...(hasTitles ? [{ key: "title", header: "Title", sortable: true, cell: (row: DirectoryRow) => row.title ?? "—" }] : []),
    { key: "department", header: "Department", sortable: true, cell: (row) => row.department ?? "—" },
    { key: "manager", header: "Manager", sortable: isHr, cell: (row) => row.manager ?? "—" },
  ];
  if (isHr) {
    columns.push({ key: "role", header: "Role", sortable: true, cell: (row) => ROLE_LABELS[row.role as Role] ?? row.role });
    columns.push({ key: "status", header: "Status", sortable: true, cell: (row) => <PersonStatusBadge status={row.status!} invitation={row.invitation} /> });
  }

  return (
    <>
      {header}
      <DirectoryFilters departments={filters.departments} managers={filters.managers} hr={isHr} views={views} />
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
