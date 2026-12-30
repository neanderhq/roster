"use client";

import type { ReactNode } from "react";
import { FilterSelect } from "@/components/app/filters";
import { SearchInput } from "@/components/app/search-input";
import { choices, type NamedRow } from "@/components/app/choices";
import { cn } from "@/lib/utils";
import { ROLE_OPTIONS } from "./person-form";

type Option = NamedRow;

const STATUSES = [
  { value: "", label: "Active and invited" },
  { value: "active", label: "Active" },
  { value: "invited", label: "Invited" },
  { value: "deactivated", label: "Deactivated" },
  { value: "all", label: "All statuses" },
];

// From here on everything fits in one row. Below it the search ends the second row, on both views, so nothing jumps.
const beside = "@min-[680px]:ml-auto @min-[680px]:block @min-[680px]:w-auto @min-[680px]:max-w-72 @min-[680px]:min-w-52 @min-[680px]:flex-1";
const besideForHr = "@min-[960px]:ml-auto @min-[960px]:block @min-[960px]:w-auto @min-[960px]:max-w-72 @min-[960px]:min-w-52 @min-[960px]:flex-1";

/** The views first, then what narrows them, and the search at the right edge. */
export function DirectoryFilters({ departments, managers, hr = false, views }: { departments: Option[]; /** Left out for the org chart, which shows managers by itself. */ managers?: Option[]; /** HR also filters the list by role and status. */ hr?: boolean; views: ReactNode }) {
  return (
    <div className="@container pb-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="max-w-full flex-none max-sm:w-full">{views}</div>
        <FilterSelect param="dept" label="Department" options={choices("All departments", departments)} />
        {managers ? <FilterSelect param="manager" label="Manager" options={choices("All managers", managers)} /> : null}
        {managers && hr ? <FilterSelect param="role" label="Role" options={[{ value: "", label: "All roles" }, ...ROLE_OPTIONS]} /> : null}
        {managers && hr ? <FilterSelect param="status" label="Status" options={STATUSES} drop="includeDeactivated" /> : null}
        <div className={cn("w-full", managers ? "sm:ml-auto sm:w-72" : "sm:flex sm:justify-end", hr ? besideForHr : beside)}>
          <SearchInput label="Search directory" placeholder={managers ? "Search name, email or title" : "Search name or title"} debounceMs={250} className={hr ? "@min-[960px]:w-full" : "@min-[680px]:w-full"} />
        </div>
      </div>
    </div>
  );
}
