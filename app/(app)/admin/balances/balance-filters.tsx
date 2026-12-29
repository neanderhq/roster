"use client";

import { usePathname } from "next/navigation";
import { filterRow, FilterSelect } from "@/components/app/filters";
import { Segments } from "@/components/app/segments";
import { choices } from "@/components/app/select-field";
import { useView } from "@/components/app/view";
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
  const pathname = usePathname();
  const { params } = useView();
  const years = [currentYear - 1, currentYear, currentYear + 1];
  if (!years.includes(year)) years.push(year);
  years.sort((a, b) => a - b);

  const href = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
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
      <FilterSelect param="dept" label="Department" drop="person" options={choices("All departments", departments)} />
      <div className="sm:ml-auto">
        <Segments label="Year" items={years.map((value) => ({ href: href({ year: String(value) }), label: String(value), current: value === year }))} />
      </div>
    </div>
  );
}
