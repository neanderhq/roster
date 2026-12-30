import { permanentRedirect } from "next/navigation";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";

/** People are imported from the directory now. */
export default async function ImportPage() {
  await authorizePage(policies.manageStaff);
  permanentRedirect("/directory?open=import");
}
