"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Label } from "@/components/ui/label";
import { SearchInput } from "@/components/app/search-input";

const selectClass =
  "h-9 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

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
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <nav aria-label="Year" className="flex gap-2">
        {years.map((value) => (
          <Link
            key={value}
            href={href({ year: String(value) })}
            aria-current={value === year ? "page" : undefined}
            className={`rounded-md border px-3 py-1 text-sm ${value === year ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
          >
            {value}
          </Link>
        ))}
      </nav>
      <div className="flex flex-col gap-1">
        <Label htmlFor="balance-dept">Department</Label>
        <select
          id="balance-dept"
          className={selectClass}
          value={searchParams.get("dept") ?? ""}
          onChange={(event) => router.replace(href({ dept: event.target.value }))}
        >
          <option value="">All departments</option>
          {departments.map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </select>
      </div>
      <div className="sm:w-72">
        <SearchInput label="Search balances" placeholder="Search by name or email" />
      </div>
    </div>
  );
}
