import "server-only";
import { notFound } from "next/navigation";
import { leaveFormData } from "@/features/leave/page-data";
import { loadLeaveDetail } from "@/features/leave/queries";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";

/** What both the drawer and the page need to edit one's own leave. */
export async function editLeaveData(requestId: string) {
  const viewer = await authorizePage(policies.submitOwnLeave);
  const detail = await loadLeaveDetail(viewer, requestId);
  if (!detail || detail.employeeId !== viewer.userId) notFound();
  const data = await leaveFormData(viewer.userId);
  const { today } = data;
  const approved = detail.status === "approved";
  // Pending leave, or approved leave that has not started.
  const editable = detail.status === "pending" || (approved && detail.startDate > today);
  return {
    detail,
    closed: editable ? null : approved ? "This leave has already started, so it can no longer be changed." : `This request was ${detail.status}, so it can no longer be changed.`,
    description: approved ? "This leave is approved. Saving sends it for approval again." : "Days off and company holidays are not counted.",
    form: {
      ...data,
      request: { id: detail.id, version: detail.version, kind: detail.kind, startDate: detail.startDate, endDate: detail.endDate, startsAtNoon: detail.startsAtNoon, endsAtNoon: detail.endsAtNoon, note: detail.note ?? "", status: detail.status as "pending" | "approved" },
    },
  };
}
