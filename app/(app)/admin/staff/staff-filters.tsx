"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { filterRow, FilterSelect } from "@/components/app/filters";
import { SearchInput } from "@/components/app/search-input";
import type { Option } from "./staff-form";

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
    <div className={filterRow}>
      <SearchInput label="Search staff" placeholder="Search name, email or title" />
      <FilterSelect aria-label="Status" value={searchParams.get("status") ?? ""} onChange={(e) => set("status", e.target.value)}>
        <option value="">All statuses</option>
        <option value="active">Active</option>
        <option value="invited">Invited</option>
        <option value="deactivated">Deactivated</option>
      </FilterSelect>
      <FilterSelect aria-label="Role" value={searchParams.get("role") ?? ""} onChange={(e) => set("role", e.target.value)}>
        <option value="">All roles</option>
        <option value="employee">Employee</option>
        <option value="manager">Manager</option>
        <option value="hr_admin">HR admin</option>
      </FilterSelect>
      <FilterSelect aria-label="Department" value={searchParams.get("department") ?? ""} onChange={(e) => set("department", e.target.value)}>
        <option value="">All departments</option>
        {departments.map((department) => (
          <option key={department.id} value={department.id}>
            {department.name}
          </option>
        ))}
      </FilterSelect>
    </div>
  );
}
