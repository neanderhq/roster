import { leavePageData } from "@/features/leave/page-data";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { LeaveDrawer } from "../../../leave/leave-drawer";

export const metadata = { title: "Request leave" };

/** /leave/new opened from inside the app: a drawer over the page it was opened from. */
export default async function NewLeaveDrawer() {
  await authorizePage(policies.submitOwnLeave);
  const { today, holidays } = await leavePageData();
  return <LeaveDrawer today={today} holidays={holidays} />;
}
