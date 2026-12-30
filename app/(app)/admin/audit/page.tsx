import Link from "next/link";
import { DataTable, parsePage, type Column } from "@/components/app/data-table";
import { choices } from "@/components/app/choices";
import { Results } from "@/components/app/view";
import { ClearFilters, FilterDate, FilterSelect } from "@/components/app/filters";
import { EmptyState } from "@/components/app/empty-state";
import { SectionHeader } from "@/components/app/section-header";
import { Pagination } from "@/components/app/pagination";
import { AUDIT_PAGE_SIZE, entityHref, listAudit, loadAuditOptions, parseAuditFilter, type AuditRow } from "@/features/audit/queries";
import { leavePageData } from "@/features/leave/page-data";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { formatInstant } from "@/lib/dates/format";
import { param, type SearchParams } from "@/lib/url";

export const metadata = { title: "Audit log" };

const show = (value: unknown): string => (value === null || value === undefined ? "—" : typeof value === "object" ? JSON.stringify(value) : String(value));

function Changes({ row }: { row: AuditRow }) {
  const keys = [...new Set([...Object.keys(row.before ?? {}), ...Object.keys(row.after ?? {})])];
  if (keys.length === 0) return <span className="text-muted-foreground">No details</span>;
  return (
    <details>
      <summary className="cursor-pointer text-sm underline-offset-4 hover:underline">
        {keys.length} {keys.length === 1 ? "field" : "fields"}
      </summary>
      <dl className="mt-2 flex max-w-64 flex-col gap-1 text-xs" aria-label={`Changes made by ${row.action}`}>
        {keys.map((key) => (
          <div key={key} className="flex flex-wrap gap-x-2">
            <dt className="font-medium">{key}</dt>
            <dd className="break-all whitespace-normal text-muted-foreground">
              {show(row.before?.[key])} <span aria-hidden="true">→</span>
              <span className="sr-only">changed to</span> <span className="text-foreground">{show(row.after?.[key])}</span>
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const viewer = await authorizePage(policies.viewAudit);
  const params = await searchParams;
  const { timezone } = await leavePageData();
  const filter = parseAuditFilter((key) => param(params, key));
  const page = parsePage(params);
  const [{ rows, total }, options] = await Promise.all([listAudit(viewer, filter, page, timezone), loadAuditOptions(viewer)]);

  // Two lines per cell, so the changes stay in sight beside the list of settings.
  const columns: Column<AuditRow>[] = [
    {
      key: "when",
      header: "When and who",
      primary: true,
      cell: (row) => (
        <>
          {formatInstant(row.at, timezone)}
          <span className="block font-normal text-muted-foreground">{row.actorName ?? (row.actorId ? "Former user" : "System")}</span>
        </>
      ),
    },
    {
      key: "action",
      header: "Action",
      cell: (row) => {
        const href = entityHref(row.entityType, row.entityId);
        const label = `${row.entityType.replaceAll("_", " ")} ${row.entityId.slice(0, 8)}`;
        return (
          <>
            <code className="text-xs">{row.action}</code>
            <span className="block text-muted-foreground">
              {href ? <Link prefetch={false} href={href} className="underline-offset-4 hover:underline">{label}</Link> : label}
            </span>
          </>
        );
      },
    },
    { key: "changes", header: "Changes", cell: (row) => <Changes row={row} /> },
  ];

  return (
    <>
      <SectionHeader title="Audit log" description="Who changed what, newest first. Only the fields that changed are shown." />
      <div className="flex flex-col gap-4">
        <div role="search" aria-label="Filter the audit log" className="flex flex-wrap items-center gap-2">
          <FilterSelect param="actor" label="Who" options={choices("Anyone", options.actors)} />
          <FilterSelect param="entity" label="Entity" options={[{ value: "", label: "Any entity" }, ...options.entityTypes.map((value) => ({ value, label: value.replaceAll("_", " ") }))]} />
          <FilterSelect param="action" label="Action" options={[{ value: "", label: "Any action" }, ...options.actions.map((value) => ({ value, label: value }))]} />
          <FilterDate param="from" label="From" />
          <FilterDate param="to" label="To" />
          <ClearFilters params={["actor", "entity", "action", "from", "to"]} />
        </div>
        <Results>
          {rows.length === 0 ? (
            <EmptyState title="Nothing matches" description="Widen the filters or clear them." />
          ) : (
            <>
              <DataTable columns={columns} rows={rows} rowKey={(row) => String(row.id)} path="/admin/audit" params={params} caption="Audit log" />
              <Pagination path="/admin/audit" params={params} page={page} total={total} pageSize={AUDIT_PAGE_SIZE} />
            </>
          )}
        </Results>
      </div>
    </>
  );
}
