import Link from "next/link";
import { cn } from "@/lib/utils";
import { withParams, type SearchParams } from "@/lib/url";

export const PAGE_SIZE = 25;

const linkClass = "inline-flex h-9 items-center rounded-md border px-3 text-sm hover:bg-accent";
const disabledClass = "inline-flex h-9 items-center rounded-md border px-3 text-sm text-muted-foreground opacity-50";

export function Pagination({
  path,
  params,
  page,
  total,
  pageSize = PAGE_SIZE,
}: {
  path: string;
  params: SearchParams;
  page: number;
  total: number;
  pageSize?: number;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(total, page * pageSize);
  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-3 pt-4 text-sm">
      <p className="text-muted-foreground" aria-live="polite">
        {total === 0 ? "No results" : `${first}–${last} of ${total}`}
      </p>
      <div className="flex items-center gap-2">
        {page > 1 ? (
          <Link className={linkClass} href={withParams(path, params, { page: page - 1 === 1 ? null : String(page - 1) })} rel="prev">
            Previous
          </Link>
        ) : (
          <span className={disabledClass} aria-disabled="true">
            Previous
          </span>
        )}
        <span className={cn("px-1")}>
          Page {page} of {pages}
        </span>
        {page < pages ? (
          <Link className={linkClass} href={withParams(path, params, { page: String(page + 1) })} rel="next">
            Next
          </Link>
        ) : (
          <span className={disabledClass} aria-disabled="true">
            Next
          </span>
        )}
      </div>
    </nav>
  );
}
