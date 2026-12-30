import "server-only";
import { loadLeaveDetail } from "@/features/leave/queries";
import { requireUser } from "@/lib/authz/viewer";
import { formatLeave } from "@/lib/dates/format";
import { param, type SearchParams } from "@/lib/url";

/** What a request is called in the browser tab. Whoever may not see it reads the same as for a request that does not exist. */
export async function requestTitle(requestId: string): Promise<string | null> {
  const viewer = await requireUser();
  const detail = await loadLeaveDetail(viewer, requestId);
  if (!detail) return null;
  return detail.employeeId === viewer.userId ? formatLeave(detail) : `${detail.employeeName}, ${formatLeave(detail)}`;
}

/** For a page that opens requests in a drawer: the open request, otherwise the page itself. */
export const titleWithRequest = (title: string) =>
  async function generateMetadata({ searchParams }: { searchParams: Promise<SearchParams> }) {
    const opened = param(await searchParams, "request");
    return { title: (opened ? await requestTitle(opened) : null) ?? title };
  };
