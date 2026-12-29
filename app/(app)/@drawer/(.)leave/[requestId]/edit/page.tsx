import { editLeaveData } from "../../../../leave/edit-data";
import { LeaveDrawer } from "../../../../leave/leave-drawer";

export const metadata = { title: "Edit leave" };

/** Editing opened from inside the app: the same drawer as a new request, over the page it was opened from. */
export default async function EditLeaveDrawer({ params }: { params: Promise<{ requestId: string }> }) {
  const { requestId } = await params;
  const { closed, description, form } = await editLeaveData(requestId);
  const path = `/leave/${requestId}/edit`;
  return closed ? <LeaveDrawer path={path} title="Edit leave" closed={closed} /> : <LeaveDrawer path={path} title="Edit leave" description={description} {...form} />;
}
