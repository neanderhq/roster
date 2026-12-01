import type { ReactNode } from "react";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";

/** Outside the loading boundary, so a refused viewer gets a real 404 status (see admin/layout.tsx). */
export default async function ApprovalsLayout({ children }: { children: ReactNode }) {
  await authorizePage(policies.viewApprovals);
  return children;
}
