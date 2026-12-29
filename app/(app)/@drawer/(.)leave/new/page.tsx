import { leaveFormData } from "@/features/leave/page-data";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { LeaveDrawer } from "../../../leave/leave-drawer";

export const metadata = { title: "Request leave" };

/** /leave/new opened from inside the app: a drawer over the page it was opened from. */
export default async function NewLeaveDrawer() {
  const viewer = await authorizePage(policies.submitOwnLeave);
  return <LeaveDrawer path="/leave/new" title="Request leave" description="Days off and company holidays are not counted." {...await leaveFormData(viewer.userId)} />;
}
