import { permanentRedirect } from "next/navigation";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";

export default async function StaffMemberPage({ params }: { params: Promise<{ userId: string }> }) {
  await authorizePage(policies.manageStaff);
  permanentRedirect(`/directory/${encodeURIComponent((await params).userId)}`);
}
