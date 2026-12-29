"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { filterRow, FilterSelect } from "@/components/app/filters";
import { Segments } from "@/components/app/segments";
import { SearchInput } from "@/components/app/search-input";

export function BalanceFilters({
  year,
  currentYear,
  departments,
}: {
  year: number;
  currentYear: number;
  departments: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const years = [currentYear - 1, currentYear, currentYear + 1];
  if (!years.includes(year)) years.push(year);
  years.sort((a, b) => a - b);

  const href = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
    }
    next.delete("page");
    next.delete("person");
    const query = next.toString();
    return query ? `${pathname}?${query}` : pathname;
  };

  return (
    <div className={filterRow}>
      <SearchInput label="Search balances" placeholder="Search by name or email" />
      <FilterSelect aria-label="Department" value={searchParams.get("dept") ?? ""} onChange={(event) => router.replace(href({ dept: event.target.value }))}>
        <option value="">All departments</option>
        {departments.map((department) => (
          <option key={department.id} value={department.id}>
            {department.name}
          </option>
        ))}
      </FilterSelect>
      <div className="sm:ml-auto">
        <Segments label="Year" items={years.map((value) => ({ href: href({ year: String(value) }), label: String(value), current: value === year }))} />
      </div>
    </div>
  );
}
