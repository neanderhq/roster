import Link from "next/link";
import { Users } from "lucide-react";
import { InitialsAvatar } from "@/components/house/initials-avatar";
import { DataTable, parsePage, parseSort, type Column } from "@/components/app/data-table";
import { EmptyState } from "@/components/app/empty-state";
import { Results } from "@/components/app/view";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { PersonStatusBadge } from "@/components/app/person-status-badge";
import { Button } from "@/components/ui/button";
import { ROLE_LABELS } from "@/features/nav";
import { listStaff, loadInviteOptions, STAFF_SORT_KEYS } from "@/features/staff/queries";
import type { Role } from "@/lib/auth/permissions";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { param, type SearchParams } from "@/lib/url";
import { InviteSheet } from "./invite-sheet";
import { StaffFilters } from "./staff-filters";

export const metadata = { title: "Staff" };

type Row = Awaited<ReturnType<typeof listStaff>>["rows"][number];

export default async function StaffPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await authorizePage(policies.manageStaff);
  const params = await searchParams;
  const sort = parseSort(params, STAFF_SORT_KEYS, { key: "name", dir: "asc" });
  const page = parsePage(params);
  const [{ rows, total }, options] = await Promise.all([
    listStaff({
      q: param(params, "q")?.trim() || undefined,
      status: param(params, "status"),
      role: param(params, "role"),
      departmentId: param(params, "department"),
      sort,
      page,
    }),
    loadInviteOptions(),
  ]);

  const columns: Column<Row>[] = [
    {
      key: "name",
      header: "Name",
      sortable: true,
      primary: true,
      cell: (row) => (
        <span className="flex items-center gap-3">
          <InitialsAvatar id={row.id} name={row.name} size="small" />
          <Link prefetch={false} href={`/admin/staff/${row.id}`} className="font-medium underline-offset-4 hover:underline">
            {row.name}
          </Link>
        </span>
      ),
    },
    { key: "email", header: "Email", sortable: true, cell: (row) => row.email },
    { key: "title", header: "Title", sortable: true, cell: (row) => row.title ?? "—" },
    { key: "department", header: "Department", sortable: true, cell: (row) => row.department ?? "—" },
    { key: "manager", header: "Manager", sortable: true, cell: (row) => row.manager ?? "—" },
    { key: "role", header: "Role", sortable: true, cell: (row) => ROLE_LABELS[row.role as Role] ?? row.role },
    { key: "status", header: "Status", sortable: true, cell: (row) => <PersonStatusBadge status={row.status} /> },
  ];

  return (
    <>
      <PageHeader
        title="Staff"
        description="Everyone in the company, their reporting lines and roles."
        action={
          <>
            <Button asChild variant="outline">
              <Link href="/admin/departments">Manage departments</Link>
            </Button>
            <InviteSheet departments={options.departments} managers={options.managers} />
          </>
        }
      />
      <StaffFilters departments={options.departments} />
      <Results>
        {rows.length === 0 ? (
          <EmptyState icon={Users} title="No one matches" description="Try a different search or clear the filters." />
        ) : (
          <>
            <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} path="/admin/staff" params={params} sort={sort} caption="Staff" />
            <Pagination path="/admin/staff" params={params} page={page} total={total} />
          </>
        )}
      </Results>
    </>
  );
}
