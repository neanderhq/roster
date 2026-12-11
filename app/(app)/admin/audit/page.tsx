import Link from "next/link";
import { DataTable, parsePage, type Column } from "@/components/app/data-table";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { buttonVariants } from "@/components/ui/button";
import { AUDIT_PAGE_SIZE, entityHref, listAudit, loadAuditOptions, parseAuditFilter, type AuditRow } from "@/features/audit/queries";
import { leavePageData } from "@/features/leave/page-data";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { formatInstant } from "@/lib/dates/format";
import { cn } from "@/lib/utils";
import { param, type SearchParams } from "@/lib/url";

export const metadata = { title: "Audit log" };

const field = "h-9 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

const show = (value: unknown): string => (value === null || value === undefined ? "—" : typeof value === "object" ? JSON.stringify(value) : String(value));

function Changes({ row }: { row: AuditRow }) {
  const keys = [...new Set([...Object.keys(row.before ?? {}), ...Object.keys(row.after ?? {})])];
  if (keys.length === 0) return <span className="text-muted-foreground">No details</span>;
  return (
    <details>
      <summary className="cursor-pointer text-sm underline-offset-4 hover:underline">
        {keys.length} {keys.length === 1 ? "field" : "fields"}
      </summary>
      <table className="mt-2 w-full text-sm">
        <caption className="sr-only">Changes made by {row.action}</caption>
        <thead>
          <tr className="text-left text-muted-foreground">
            <th scope="col" className="pr-4 font-medium">Field</th>
            <th scope="col" className="pr-4 font-medium">Before</th>
            <th scope="col" className="font-medium">After</th>
          </tr>
        </thead>
        <tbody>
          {keys.map((key) => (
            <tr key={key} className="align-top">
              <th scope="row" className="pr-4 text-left font-medium">{key}</th>
              <td className="pr-4 break-all">{show(row.before?.[key])}</td>
              <td className="break-all">{show(row.after?.[key])}</td>
            </tr>
          ))}
        </tbody>
      </table>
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
        <form method="get" action="/admin/audit" className="grid gap-4 rounded-xl border bg-card p-6 sm:grid-cols-2 xl:grid-cols-6" aria-label="Filter the audit log">
          <label className="flex flex-col gap-1 text-sm">
            Who
            <select name="actor" defaultValue={filter.actorId ?? ""} className={field}>
              <option value="">Anyone</option>
              {options.actors.map((actor) => (
                <option key={actor.id} value={actor.id}>
                  {actor.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Entity
            <select name="entity" defaultValue={filter.entityType ?? ""} className={field}>
              <option value="">Any entity</option>
              {options.entityTypes.map((value) => (
                <option key={value} value={value}>
                  {value.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Action
            <select name="action" defaultValue={filter.action ?? ""} className={field}>
              <option value="">Any action</option>
              {options.actions.map((value) => (
                <option key={value} value={value}>
                  {value}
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
          <div className="flex items-end gap-2">
            <button type="submit" className={cn(buttonVariants())}>
              Apply filters
            </button>
            <Link href="/admin/audit" className={cn(buttonVariants({ variant: "outline" }))}>
              Clear
            </Link>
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
