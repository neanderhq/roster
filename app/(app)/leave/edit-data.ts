import "server-only";
import { notFound } from "next/navigation";
import { leavePageData } from "@/features/leave/page-data";
import { loadLeaveDetail, openLeave } from "@/features/leave/queries";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";

/** What both the drawer and the page need to edit one's own leave. */
export async function editLeaveData(requestId: string) {
  const viewer = await authorizePage(policies.submitOwnLeave);
  const detail = await loadLeaveDetail(viewer, requestId);
  if (!detail || detail.employeeId !== viewer.userId) notFound();
  const { today, holidays } = await leavePageData();
  const ownLeave = await openLeave(viewer.userId, today);
  const approved = detail.status === "approved";
  // Pending leave, or approved leave that has not started.
  const editable = detail.status === "pending" || (approved && detail.startDate > today);
  return {
    detail,
    closed: editable ? null : approved ? "This leave has already started, so it can no longer be changed." : `This request was ${detail.status}, so it can no longer be changed.`,
    description: approved ? "This leave is approved. Saving sends it for approval again." : "Weekends and company holidays are not counted.",
    form: {
      today,
      holidays,
      ownLeave,
      request: { id: detail.id, version: detail.version, startDate: detail.startDate, endDate: detail.endDate, note: detail.note ?? "", status: detail.status as "pending" | "approved" },
    },
  };
}
