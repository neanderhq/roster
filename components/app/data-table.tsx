import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { withParams, type SearchParams } from "@/lib/url";

export type Column<Row> = {
  key: string;
  header: string;
  /** Sortable columns link to `?sort=key&dir=asc|desc`; the page's loader applies it. */
  sortable?: boolean;
  cell: (row: Row) => ReactNode;
  /** Shown as the entry's title below 640 px instead of a labelled line. */
  primary?: boolean;
  numeric?: boolean;
};

export type SortState = { key: string; dir: "asc" | "desc" };

/**
 * Server-rendered table. Sorting and paging live in the URL. Below 640 px each row becomes
 * a stacked entry with the column header as a label.
 */
export function DataTable<Row>({
  columns,
  rows,
  rowKey,
  path,
  params,
  sort,
  caption,
}: {
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  path: string;
  params: SearchParams;
  sort?: SortState;
  caption: string;
}) {
  return (
    <>
      <div data-table-frame="" className="hidden overflow-clip sm:block">
        <Table>
          <caption className="sr-only">{caption}</caption>
          <TableHeader>
            <TableRow>
              {columns.map((column) => {
                const active = sort?.key === column.key;
                const nextDir = active && sort.dir === "asc" ? "desc" : "asc";
                return (
                  <TableHead key={column.key} className={column.numeric ? "text-right" : undefined} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
                    {column.sortable ? (
                      <Link prefetch={false}
                        href={withParams(path, params, { sort: column.key, dir: nextDir, page: null })}
                        className="inline-flex items-center gap-1 rounded transition-colors hover:text-foreground"
                      >
                        {column.header}
                        {active ? sort.dir === "asc" ? <ArrowUp aria-hidden className="size-3" /> : <ArrowDown aria-hidden className="size-3" /> : null}
                      </Link>
                    ) : (
                      column.header
                    )}
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={rowKey(row)}>
                {columns.map((column) => (
                  <TableCell key={column.key} className={column.numeric ? "text-right tabular-nums" : undefined}>{column.cell(row) ?? "—"}</TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul data-panel="" className="sm:hidden" aria-label={caption}>
        {rows.map((row) => (
          <li key={rowKey(row)} className="flex flex-col gap-1.5 border-t border-(--edge) p-4 text-sm first:border-t-0">
            {columns.map((column) =>
              column.primary ? (
                <div key={column.key} className="text-sm font-medium">
                  {column.cell(row)}
                </div>
              ) : (
                <div key={column.key} className="flex justify-between gap-4">
                  <span className="text-muted-foreground">{column.header}</span>
                  <span className="min-w-0 break-words text-right">{column.cell(row)}</span>
                </div>
              ),
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

export function parseSort(params: SearchParams, allowed: readonly string[], fallback: SortState): SortState {
  const key = typeof params.sort === "string" ? params.sort : undefined;
  const dir = params.dir === "desc" ? "desc" : params.dir === "asc" ? "asc" : undefined;
  return key && allowed.includes(key) ? { key, dir: dir ?? "asc" } : fallback;
}

export function parsePage(params: SearchParams): number {
  const raw = Number(typeof params.page === "string" ? params.page : "1");
  return Number.isInteger(raw) && raw >= 1 ? raw : 1;
}
