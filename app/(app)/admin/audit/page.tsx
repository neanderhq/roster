import Link from "next/link";
import { DataTable, parsePage, type Column } from "@/components/app/data-table";
import { FilterDate, FilterSelect } from "@/components/app/filters";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { Button } from "@/components/ui/button";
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
      <dl className="mt-2 flex flex-col gap-1 text-xs" aria-label={`Changes made by ${row.action}`}>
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

  const columns: Column<AuditRow>[] = [
    { key: "when", header: "When", primary: true, cell: (row) => formatInstant(row.at, timezone) },
    { key: "actor", header: "Who", cell: (row) => row.actorName ?? (row.actorId ? "Former user" : "System") },
    { key: "action", header: "Action", cell: (row) => <code className="text-xs">{row.action}</code> },
    {
      key: "entity",
      header: "Entity",
      cell: (row) => {
        const href = entityHref(row.entityType, row.entityId);
        const label = `${row.entityType.replaceAll("_", " ")} ${row.entityId.slice(0, 8)}`;
        return href ? (
          <Link href={href} className="underline-offset-4 hover:underline">
            {label}
          </Link>
        ) : (
          label
        );
      },
    },
    { key: "changes", header: "Changes", cell: (row) => <Changes row={row} /> },
  ];

  return (
    <>
      <PageHeader title="Audit log" description="Who changed what, newest first. Only the fields that changed are shown." />
      <div className="flex flex-col gap-4">
        <form method="get" action="/admin/audit" role="search" aria-label="Filter the audit log" className="flex flex-wrap items-center gap-2">
          <FilterSelect name="actor" aria-label="Who" defaultValue={filter.actorId ?? ""}>
            <option value="">Anyone</option>
            {options.actors.map((actor) => (
              <option key={actor.id} value={actor.id}>
                {actor.name}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect name="entity" aria-label="Entity" defaultValue={filter.entityType ?? ""}>
            <option value="">Any entity</option>
            {options.entityTypes.map((value) => (
              <option key={value} value={value}>
                {value.replaceAll("_", " ")}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect name="action" aria-label="Action" defaultValue={filter.action ?? ""}>
            <option value="">Any action</option>
            {options.actions.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </FilterSelect>
          <FilterDate name="from" label="From" defaultValue={filter.from ?? ""} />
          <FilterDate name="to" label="To" defaultValue={filter.to ?? ""} />
          <div className="flex items-center gap-2">
            <Button type="submit" variant="outline">
              Apply filters
            </Button>
            <Button asChild variant="ghost">
              <Link href="/admin/audit">Clear</Link>
            </Button>
          </div>
        </form>
        {rows.length === 0 ? (
          <EmptyState title="Nothing matches" description="Widen the filters or clear them." />
        ) : (
          <>
            <DataTable columns={columns} rows={rows} rowKey={(row) => String(row.id)} path="/admin/audit" params={params} caption="Audit log" />
            <Pagination path="/admin/audit" params={params} page={page} total={total} pageSize={AUDIT_PAGE_SIZE} />
          </>
        )}
      </div>
    </>
  );
}
