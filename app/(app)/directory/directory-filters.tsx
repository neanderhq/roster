"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FilterCheck, filterRow, FilterSelect } from "@/components/app/filters";
import { SearchInput } from "@/components/app/search-input";

type Option = { id: string; name: string };

export function DirectoryFilters({
  departments,
  managers,
  canIncludeDeactivated,
}: {
  departments: Option[];
  managers: Option[];
  canIncludeDeactivated: boolean;
}) {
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
      <SearchInput label="Search directory" placeholder="Search name, email or title" debounceMs={250} />
      <FilterSelect aria-label="Department" value={searchParams.get("dept") ?? ""} onChange={(event) => set("dept", event.target.value)}>
        <option value="">All departments</option>
        {departments.map((department) => (
          <option key={department.id} value={department.id}>
            {department.name}
          </option>
        ))}
      </FilterSelect>
      <FilterSelect aria-label="Manager" value={searchParams.get("manager") ?? ""} onChange={(event) => set("manager", event.target.value)}>
        <option value="">All managers</option>
        {managers.map((manager) => (
          <option key={manager.id} value={manager.id}>
            {manager.name}
          </option>
        ))}
      </FilterSelect>
      {canIncludeDeactivated ? (
        <FilterCheck
            checked={searchParams.get("includeDeactivated") === "1"}
            onChange={(event) => set("includeDeactivated", event.target.checked ? "1" : "")}
        >
          Include deactivated
        </FilterCheck>
      ) : null}
    </div>
  );
}
