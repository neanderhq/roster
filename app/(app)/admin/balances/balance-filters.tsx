import { filterRow, FilterSelect, FilterYear } from "@/components/app/filters";
import { choices } from "@/components/app/choices";
import { SearchInput } from "@/components/app/search-input";

export function BalanceFilters({ years, currentYear, departments }: { years: number[]; currentYear: number; departments: Array<{ id: string; name: string }> }) {
  return (
    <div className={filterRow}>
      <SearchInput label="Search balances" placeholder="Search by name or email" />
      <FilterSelect param="dept" label="Department" drop="person" options={choices("All departments", departments)} />
      <FilterYear years={years} current={currentYear} drop="person" />
    </div>
  );
}
