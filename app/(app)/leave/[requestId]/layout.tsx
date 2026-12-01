import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { loadLeaveDetail } from "@/features/leave/queries";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";

/**
 * Outside the loading boundary, so a request the viewer may not see is a real 404 status
 * (see admin/layout.tsx). The page loads the same detail again for its content.
 */
export default async function LeaveRequestLayout({ children, params }: { children: ReactNode; params: Promise<{ requestId: string }> }) {
  const viewer = await authorizePage(policies.submitOwnLeave);
  // ponytail: one extra single-row read per request page; share it with React cache() if it ever shows up in timings.
  if (!(await loadLeaveDetail(viewer, (await params).requestId))) notFound();
  return children;
}
