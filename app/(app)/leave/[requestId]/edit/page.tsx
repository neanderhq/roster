import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { RecordName } from "@/components/app/record-name";
import { formatLongRange } from "@/lib/dates/format";
import { leavePageData } from "@/features/leave/page-data";
import { loadLeaveDetail } from "@/features/leave/queries";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { LeaveForm } from "../../leave-form";

export const metadata = { title: "Edit leave request" };

export default async function EditLeavePage({ params }: { params: Promise<{ requestId: string }> }) {
  const viewer = await authorizePage(policies.submitOwnLeave);
  const { requestId } = await params;
  const detail = await loadLeaveDetail(viewer, requestId);
  const { today, holidays } = await leavePageData();
  // Only the requester edits, and only pending leave or approved leave that has not started.
  if (!detail || detail.employeeId !== viewer.userId) notFound();
  const editable = detail.status === "pending" || (detail.status === "approved" && detail.startDate > today);
  if (!editable) notFound();
  return (
    <>
      <RecordName name={formatLongRange(detail.startDate, detail.endDate)} />
      <PageHeader
        title="Edit leave request"
        description={detail.status === "approved" ? "This leave is approved. Changing it sends it for approval again." : "Change the dates or note of your pending request."}
      />
      <LeaveForm today={today} holidays={holidays} request={{ id: detail.id, version: detail.version, startDate: detail.startDate, endDate: detail.endDate, note: detail.note ?? "" }} />
    </>
  );
}
