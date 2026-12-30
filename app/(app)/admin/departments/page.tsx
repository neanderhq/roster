import { SectionHeader } from "@/components/app/section-header";
import { loadDepartmentsWithCounts } from "@/features/staff/queries";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { DepartmentManager } from "./department-manager";

export const metadata = { title: "Departments" };

export default async function DepartmentsPage() {
  await authorizePage(policies.manageStaff);
  const departments = await loadDepartmentsWithCounts();
  return (
    <>
      <SectionHeader title="Departments" description="Add, rename or archive departments. An empty one can also be deleted." />
      <DepartmentManager departments={departments} />
    </>
  );
}
