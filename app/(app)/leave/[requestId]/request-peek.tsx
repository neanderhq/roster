import { StatusBadge } from "@/components/status-badge";
import type { LeaveDetail } from "@/features/leave/queries";
import type { IsoDate } from "@/lib/dates/iso";
import { formatLongRange } from "@/lib/dates/format";
import { RequestActivity, requestButtons, RequestSummary } from "./request-detail";
import { RequestDrawer } from "./request-drawer";

/** A request opened from another page, with the same details and buttons as its own page. */
export function RequestPeek({ detail, viewerId, today, timezone, closed }: { detail: LeaveDetail; viewerId: string; today: IsoDate; timezone: string; closed: string }) {
  return (
    <RequestDrawer
      key={detail.id}
      closed={closed}
      buttons={requestButtons(detail, viewerId, today)}
      title={detail.employeeId === viewerId ? "Your leave request" : `${detail.employeeName}'s leave request`}
      description={
        <span className="flex flex-wrap items-center gap-2">
          {formatLongRange(detail.startDate, detail.endDate)} {detail.startDate.slice(0, 4)} <StatusBadge status={detail.status} />
        </span>
      }
    >
      <RequestSummary detail={detail} viewerId={viewerId} today={today} />
      <section aria-labelledby="request-activity" className="-mx-6 max-sm:-mx-4 [&_li]:border-t-0 max-sm:[&_li]:px-4">
        <h3 id="request-activity" className="px-6 text-sm font-semibold max-sm:px-4">Activity</h3>
        <RequestActivity detail={detail} timezone={timezone} />
      </section>
    </RequestDrawer>
  );
}
