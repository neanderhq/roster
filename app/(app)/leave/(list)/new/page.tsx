import { PageHeader } from "@/components/app/page-header";
import { leavePageData } from "@/features/leave/page-data";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { LeaveForm } from "../../leave-form";

export const metadata = { title: "Request leave" };

export default async function NewLeavePage() {
  await authorizePage(policies.submitOwnLeave);
  const { today, holidays } = await leavePageData();
  return (
    <>
      <PageHeader title="Request leave" description="Choose your dates. Weekends and company holidays are not counted." />
      <LeaveForm today={today} holidays={holidays} />
    </>
  );
}
