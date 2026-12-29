"use client";

import { filterRow, FilterSelect } from "@/components/app/filters";
import { SearchInput } from "@/components/app/search-input";
import { choices } from "@/components/app/select-field";
import { ROLE_OPTIONS, type Option } from "./staff-form";

const STATUSES = [
  { value: "", label: "All statuses" },
  { value: "active", label: "Active" },
  { value: "invited", label: "Invited" },
  { value: "deactivated", label: "Deactivated" },
];

export function StaffFilters({ departments }: { departments: Option[] }) {
  return (
    <div className={filterRow}>
      <SearchInput label="Search staff" placeholder="Search name, email or title" />
      <FilterSelect param="status" label="Status" options={STATUSES} />
      <FilterSelect param="role" label="Role" options={[{ value: "", label: "All roles" }, ...ROLE_OPTIONS]} />
      <FilterSelect param="department" label="Department" options={choices("All departments", departments)} />
    </div>
  );
}
