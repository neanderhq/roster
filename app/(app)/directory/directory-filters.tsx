"use client";

import { FilterCheck, filterRow, FilterSelect } from "@/components/app/filters";
import { SearchInput } from "@/components/app/search-input";
import { choices } from "@/components/app/select-field";

type Option = { id: string; name: string };

export function DirectoryFilters({ departments, managers, canIncludeDeactivated }: { departments: Option[]; managers: Option[]; canIncludeDeactivated: boolean }) {
  return (
    <div className={filterRow}>
      <SearchInput label="Search directory" placeholder="Search name, email or title" debounceMs={250} />
      <FilterSelect param="dept" label="Department" options={choices("All departments", departments)} />
      <FilterSelect param="manager" label="Manager" options={choices("All managers", managers)} />
      {canIncludeDeactivated ? (
        <FilterCheck param="includeDeactivated" value="1">
          Include deactivated
        </FilterCheck>
      ) : null}
    </div>
  );
}
