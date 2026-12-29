"use client";

import type { ReactNode } from "react";
import { filterRow, FilterSelect } from "@/components/app/filters";
import { SearchInput } from "@/components/app/search-input";
import { choices } from "@/components/app/choices";
import { ROLE_OPTIONS } from "./person-form";

type Option = { id: string; name: string };

const STATUSES = [
  { value: "", label: "Active and invited" },
  { value: "active", label: "Active" },
  { value: "invited", label: "Invited" },
  { value: "deactivated", label: "Deactivated" },
  { value: "all", label: "All statuses" },
];

export function DirectoryFilters({ departments, managers, hr = false, views }: { departments: Option[]; /** Left out for the org chart, which shows managers by itself. */ managers?: Option[]; /** HR also filters by role and status. */ hr?: boolean; views: ReactNode }) {
  return (
    <div className={filterRow}>
      <SearchInput label="Search directory" placeholder={managers ? "Search name, email or title" : "Search name or title"} debounceMs={250} />
      <FilterSelect param="dept" label="Department" options={choices("All departments", departments)} />
      {managers ? <FilterSelect param="manager" label="Manager" options={choices("All managers", managers)} /> : null}
      {hr ? <FilterSelect param="role" label="Role" options={[{ value: "", label: "All roles" }, ...ROLE_OPTIONS]} /> : null}
      {hr ? <FilterSelect param="status" label="Status" options={STATUSES} drop="includeDeactivated" /> : null}
      <div className="sm:ml-auto">{views}</div>
    </div>
  );
}
