import Link from "next/link";
import { Button } from "@/components/ui/button";
import { withParams, type SearchParams } from "@/lib/url";

export const PAGE_SIZE = 25;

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
          <Button asChild variant="outline"><Link href={withParams(path, params, { page: page - 1 === 1 ? null : String(page - 1) })} rel="prev">Previous</Link></Button>
        ) : (
          <Button variant="outline" disabled>Previous</Button>
        )}
        <span className="px-1 text-muted-foreground">
          Page {page} of {pages}
        </span>
        {page < pages ? (
          <Button asChild variant="outline"><Link href={withParams(path, params, { page: String(page + 1) })} rel="next">Next</Link></Button>
        ) : (
          <Button variant="outline" disabled>Next</Button>
        )}
      </div>
    </nav>
  );
}
