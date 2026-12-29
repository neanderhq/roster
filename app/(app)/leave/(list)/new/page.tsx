import { PageHeader } from "@/components/app/page-header";
import { leaveFormData } from "@/features/leave/page-data";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { LeaveForm } from "../../leave-form";

export const metadata = { title: "Request leave" };

export default async function NewLeavePage() {
  const viewer = await authorizePage(policies.submitOwnLeave);
  return (
    <>
      <PageHeader title="Request leave" description="Choose your dates. Days off and company holidays are not counted." />
      <LeaveForm {...await leaveFormData(viewer.userId)} />
    </>
  );
}
