"use client";

import type { ReactNode } from "react";
import { FilterCheck, filterRow, FilterSelect } from "@/components/app/filters";
import { SearchInput } from "@/components/app/search-input";
import { choices } from "@/components/app/choices";

type Option = { id: string; name: string };

export function DirectoryFilters({ departments, managers, canIncludeDeactivated = false, views }: { departments: Option[]; /** Left out for the org chart, which shows managers by itself. */ managers?: Option[]; canIncludeDeactivated?: boolean; views: ReactNode }) {
  return (
    <div className={filterRow}>
      <SearchInput label="Search directory" placeholder={managers ? "Search name, email or title" : "Search name or title"} debounceMs={250} />
      <FilterSelect param="dept" label="Department" options={choices("All departments", departments)} />
      {managers ? <FilterSelect param="manager" label="Manager" options={choices("All managers", managers)} /> : null}
      {canIncludeDeactivated ? (
        <FilterCheck param="includeDeactivated" value="1">
          Include deactivated
        </FilterCheck>
      ) : null}
      <div className="sm:ml-auto">{views}</div>
    </div>
  );
}
