import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { Panel, PanelBody } from "@/components/app/panel";
import { RecordName } from "@/components/app/record-name";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { leavePageData } from "@/features/leave/page-data";
import { loadLeaveDetail } from "@/features/leave/queries";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { KIND_LABELS } from "@/lib/leave-kinds";
import { formatLeave } from "@/lib/dates/format";
import { plural, RequestActivity, requestButtons, RequestSummary } from "./request-detail";

export const metadata = { title: "Leave request" };

export default async function LeaveDetailPage({ params }: { params: Promise<{ requestId: string }> }) {
  const viewer = await authorizePage(policies.submitOwnLeave);
  const { requestId } = await params;
  const detail = await loadLeaveDetail(viewer, requestId);
  if (!detail) notFound();
  const { today, timezone } = await leavePageData();

  const own = detail.employeeId === viewer.userId;
  const datesLabel = formatLeave(detail);

  return (
    <>
      <RecordName name={datesLabel} />
      <PageHeader
        title={datesLabel}
        status={<StatusBadge status={detail.status} />}
        description={`${detail.employeeName} · ${KIND_LABELS[detail.kind]} · ${plural(detail.workingDays, "working day")} · ${detail.startDate.slice(0, 4)}`}
        action={
          <>
            {own ? null : (
              <Button asChild variant="outline">
                <Link href={`/directory/${detail.employeeId}`}>View {detail.employeeName}</Link>
              </Button>
            )}
            {requestButtons(detail, viewer.userId, today)}
          </>
        }
      />
      <div className="flex flex-col gap-6">
        <Panel title="Summary">
          <PanelBody className="flex flex-col gap-5">
            <RequestSummary detail={detail} viewerId={viewer.userId} today={today} />
          </PanelBody>
        </Panel>
        <Panel title="Activity">
          <RequestActivity detail={detail} timezone={timezone} />
        </Panel>
      </div>
    </>
  );
}
