"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SearchInput } from "@/components/app/search-input";
import type { Option } from "./staff-form";

const selectClass = "h-9 rounded-md border border-input bg-background px-3 text-sm";

export function StaffFilters({ departments }: { departments: Option[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function set(key: string, value: string) {
    const next = new URLSearchParams(searchParams.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete("page");
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname);
  }

  return (
    <div className="flex flex-col gap-3 pb-4 sm:flex-row sm:flex-wrap sm:items-center">
      <SearchInput label="Search staff" placeholder="Search name, email or title" />
      <select aria-label="Status" className={selectClass} value={searchParams.get("status") ?? ""} onChange={(e) => set("status", e.target.value)}>
        <option value="">All statuses</option>
        <option value="active">Active</option>
        <option value="invited">Invited</option>
        <option value="deactivated">Deactivated</option>
      </select>
      <select aria-label="Role" className={selectClass} value={searchParams.get("role") ?? ""} onChange={(e) => set("role", e.target.value)}>
        <option value="">All roles</option>
        <option value="employee">Employee</option>
        <option value="manager">Manager</option>
        <option value="hr_admin">HR admin</option>
      </select>
      <select aria-label="Department" className={selectClass} value={searchParams.get("department") ?? ""} onChange={(e) => set("department", e.target.value)}>
        <option value="">All departments</option>
        {departments.map((department) => (
          <option key={department.id} value={department.id}>
            {department.name}
          </option>
        ))}
      </select>
    </div>
  );
}
