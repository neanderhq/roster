import { PageHeader } from "@/components/app/page-header";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { ImportClient } from "./import-client";

export const metadata = { title: "Import staff" };

export default async function ImportPage() {
  await authorizePage(policies.manageStaff);
  return (
    <>
      <PageHeader
        title="Import staff"
        description="Create or update many people from a reviewed CSV file."
      />
      <ImportClient />
    </>
  );
}
