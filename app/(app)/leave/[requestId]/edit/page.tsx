import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { RecordName } from "@/components/app/record-name";
import { formatLongRange } from "@/lib/dates/format";
import { editLeaveData } from "../../edit-data";
import { LeaveForm } from "../../leave-form";

export const metadata = { title: "Edit leave" };

export default async function EditLeavePage({ params }: { params: Promise<{ requestId: string }> }) {
  const { detail, closed, description, form } = await editLeaveData((await params).requestId);
  if (closed) notFound();
  return (
    <>
      <RecordName name={formatLongRange(detail.startDate, detail.endDate)} />
      <PageHeader title="Edit leave" description={description} />
      <LeaveForm {...form} />
    </>
  );
}
