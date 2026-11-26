"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SearchInput } from "@/components/app/search-input";

type Option = { id: string; name: string };

const selectClass = "h-9 rounded-md border border-input bg-background px-3 text-sm";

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
    <div className="flex flex-col gap-3 pb-4 sm:flex-row sm:flex-wrap sm:items-center">
      <SearchInput label="Search directory" placeholder="Search name, email or title" debounceMs={250} />
      <select aria-label="Department" className={selectClass} value={searchParams.get("dept") ?? ""} onChange={(event) => set("dept", event.target.value)}>
        <option value="">All departments</option>
        {departments.map((department) => (
          <option key={department.id} value={department.id}>
            {department.name}
          </option>
        ))}
      </select>
      <select aria-label="Manager" className={selectClass} value={searchParams.get("manager") ?? ""} onChange={(event) => set("manager", event.target.value)}>
        <option value="">All managers</option>
        {managers.map((manager) => (
          <option key={manager.id} value={manager.id}>
            {manager.name}
          </option>
        ))}
      </select>
      {canIncludeDeactivated ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={searchParams.get("includeDeactivated") === "1"}
            onChange={(event) => set("includeDeactivated", event.target.checked ? "1" : "")}
          />
          Include deactivated
        </label>
      ) : null}
    </div>
  );
}
