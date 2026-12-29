import Link from "next/link";
import { Users } from "lucide-react";
import { PersonAvatar } from "@/components/app/person-avatar";
import { DataTable, parsePage, type Column } from "@/components/app/data-table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/app/empty-state";
import { Results } from "@/components/app/view";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { firstLeaveYear, loadBalance, listBalances, type BalanceRow } from "@/features/balances/queries";
import { loadSettings } from "@/features/settings/queries";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { db } from "@/lib/db/client";
import { departments, user } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { today } from "@/lib/dates/today";
import { leaveYearsFrom, pickYear } from "@/lib/years";
import { param, withParams, type SearchParams } from "@/lib/url";
import { carryOverYears } from "@/features/balances/carry-over";
import { CarryOver } from "./carry-over";
import { BalanceFilters } from "./balance-filters";
import { BalanceSheet } from "./balance-sheet";

export const metadata = { title: "Balances" };

export default async function BalancesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const viewer = await authorizePage(policies.manageLeaveSettings);
  const params = await searchParams;
  const settings = await loadSettings();
  const todayDate = today(settings.timezone);
  const currentYear = Number(todayDate.slice(0, 4));
  const year = pickYear(param(params, "year"), currentYear);
  const page = parsePage(params);
  const personId = param(params, "person");

  const [{ rows, total }, departmentOptions, selected, firstYear, carryYears] = await Promise.all([
    listBalances(viewer, { year, departmentId: param(params, "dept") || undefined, q: param(params, "q")?.trim() || undefined, page }),
    db().select({ id: departments.id, name: departments.name }).from(departments).orderBy(departments.name),
    personId ? loadBalance(personId, year, todayDate) : Promise.resolve(null),
    firstLeaveYear(),
    carryOverYears(currentYear),
  ]);
  const selectedPerson = selected && personId ? await personName(personId) : null;

  const open = (row: BalanceRow) => withParams("/admin/balances", params, { person: row.staffId });
  const columns: Column<BalanceRow>[] = [
    {
      key: "name",
      header: "Name",
      primary: true,
      cell: (row) => (
        <span className="flex items-center gap-3">
          <PersonAvatar id={row.staffId} name={row.name} size="small" />
          <Link prefetch={false} href={open(row)} className="font-medium underline-offset-4 hover:underline">
            {row.name}
          </Link>
        </span>
      ),
    },
    { key: "department", header: "Department", cell: (row) => row.department ?? "—" },
    { key: "allowance", numeric: true, header: "Allowance", cell: (row) => row.allowance },
    { key: "opening", numeric: true, header: "Opening", cell: (row) => row.opening },
    { key: "adjustments", numeric: true, header: "Adjustments", cell: (row) => row.adjustments },
    { key: "used", numeric: true, header: "Used", cell: (row) => row.used },
    { key: "pending", numeric: true, header: "Pending", cell: (row) => row.pending },
    {
      key: "requests",
      header: "Requests",
      cell: (row) => (
        <Link prefetch={false} href={`/admin/leave?person=${row.staffId}&year=${year}`} className="underline-offset-4 hover:underline">
          View requests
        </Link>
      ),
    },
    {
      key: "available", numeric: true,
      header: "Available",
      cell: (row) => (
        <span className={row.available < 0 ? "font-semibold text-destructive" : undefined}>
          {row.available}
          {row.available < 0 ? <Badge variant="destructive" className="ml-2">Negative balance – review</Badge> : null}
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Balances"
        description={`Allowances, opening balances and adjustments for ${year}.`}
        // In the first half of a year, the year before is the one to settle.
        action={carryYears.length > 0 ? <CarryOver years={carryYears} initial={carryYears.length > 1 && Number(todayDate.slice(5, 7)) > 6 ? currentYear : carryYears[0]!} /> : undefined}
      />
      <BalanceFilters years={leaveYearsFrom(firstYear, currentYear, year)} departments={departmentOptions} currentYear={currentYear} />
      <Results>
        {rows.length === 0 ? (
          <EmptyState icon={Users} title="No one matches" description="Try a different search or department." />
        ) : (
          <>
            <DataTable columns={columns} rows={rows} rowKey={(row) => row.staffId} path="/admin/balances" params={params} caption={`Balances for ${year}`} />
            <Pagination path="/admin/balances" params={params} page={page} total={total} />
          </>
        )}
      </Results>
      {selected && selectedPerson ? (
        <BalanceSheet balance={selected} name={selectedPerson} closeHref={withParams("/admin/balances", params, { person: null })} />
      ) : null}
    </>
  );
}

async function personName(id: string) {
  const [row] = await db().select({ name: user.name }).from(user).where(eq(user.id, id)).limit(1);
  return row?.name ?? null;
}
