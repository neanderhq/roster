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
      <SectionHeader title="Departments" description="Add, rename or remove departments. A department with people in it cannot be removed." />
      <DepartmentManager departments={departments} />
    </>
  );
}
