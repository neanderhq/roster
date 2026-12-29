import { leavePageData } from "@/features/leave/page-data";
import { openLeave } from "@/features/leave/queries";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { LeaveDrawer } from "../../../leave/leave-drawer";

export const metadata = { title: "Request leave" };

/** /leave/new opened from inside the app: a drawer over the page it was opened from. */
export default async function NewLeaveDrawer() {
  const viewer = await authorizePage(policies.submitOwnLeave);
  const { today, holidays } = await leavePageData();
  return <LeaveDrawer path="/leave/new" title="Request leave" description="Weekends and company holidays are not counted." today={today} holidays={holidays} ownLeave={await openLeave(viewer.userId, today)} />;
}
