"use client";

import { DateField } from "@/components/app/date-field";
import { yearChoices, type Choice } from "@/components/app/choices";
import { MultiSelect } from "@/components/house/multi-select";
import { SelectField } from "@/components/app/select-field";
import { useView } from "@/components/app/view";
import { Button } from "@/components/ui/button";

/** Search and filters on one line above a list. Each control names itself, so none needs a label above it. */
export const filterRow = "flex flex-wrap items-center gap-2 pb-4";
const filterSize = "flex-1 basis-40 sm:w-auto sm:flex-none sm:basis-auto";

/** A list that filters the page through one word of its address. `drop` names other words that no longer fit. */
export function FilterSelect({ param, label, options, fallback = "", drop }: { param: string; label: string; options: readonly Choice[]; fallback?: string; drop?: string }) {
  const { params, filter } = useView();
  return (
    <SelectField
      label={label}
      options={options}
      value={params.get(param) ?? fallback}
      onChange={(value) =>
        filter((next) => {
          if (value) next.set(param, value);
          else next.delete(param);
          if (drop) next.delete(drop);
        })
      }
      className={`${filterSize} sm:max-w-56`}
    />
  );
}

/** The leave year a page shows. The one it starts on stays out of the address. */
export function FilterYear({ years, current, start = current, drop }: { years: readonly number[]; current: number; /** The year without one in the address, when it is not the current one. */ start?: number; drop?: string }) {
  const { params, filter } = useView();
  // The page falls back to its first year when the address asks for one it does not have.
  const asked = params.get("year");
  return (
    <SelectField
      label="Leave year"
      options={yearChoices(years, current)}
      value={asked && years.includes(Number(asked)) ? asked : String(start)}
      onChange={(value) =>
        filter((next) => {
          if (value === String(start)) next.delete("year");
          else next.set("year", value);
          if (drop) next.delete(drop);
        })
      }
      className="w-40 flex-none"
    />
  );
}

export function FilterDate({ param, label }: { param: string; label: string }) {
  const { params, filter } = useView();
  return (
    <DateField
      label={label}
      caption
      clearable
      value={params.get(param) ?? ""}
      onChange={(value) => filter((next) => (value ? next.set(param, value) : next.delete(param)))}
      className={filterSize}
    />
  );
}

/** Several at once, as in ?status=pending,approved. Older addresses repeat the word instead; both work. */
export function FilterMany({ param, ...list }: { param: string; label: string; all: string; many: string; options: readonly Choice[] }) {
  const { params, filter } = useView();
  return (
    <MultiSelect
      {...list}
      value={params.getAll(param).flatMap((entry) => entry.split(","))}
      onChange={(value) => filter((next) => (value.length ? next.set(param, value.join(",")) : next.delete(param)))}
      className={filterSize}
    />
  );
}

export function ClearFilters({ params: names }: { params: string[] }) {
  const { params, filter } = useView();
  if (!names.some((name) => params.get(name))) return null;
  return (
    <Button type="button" variant="ghost" onClick={() => filter((next) => names.forEach((name) => next.delete(name)))}>
      Clear filters
    </Button>
  );
}
