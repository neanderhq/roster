"use client";

import type { ReactNode } from "react";
import { DateField } from "@/components/app/date-field";
import { yearChoices, type Choice } from "@/components/app/choices";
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

/** The leave year a page shows. The current one is the default and stays out of the address. */
export function FilterYear({ years, current, drop }: { years: readonly number[]; current: number; drop?: string }) {
  const { params, filter } = useView();
  // The page falls back to the current year when the address asks for one it does not have.
  const asked = params.get("year");
  return (
    <SelectField
      label="Leave year"
      options={yearChoices(years, current)}
      value={asked && years.includes(Number(asked)) ? asked : String(current)}
      onChange={(value) =>
        filter((next) => {
          if (value === String(current)) next.delete("year");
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

/** One tick box. Several with the same `param` add up, as in ?status=pending,approved. */
export function FilterCheck({ param, value, children }: { param: string; value: string; children: ReactNode }) {
  const { params, filter } = useView();
  const chosen = params.getAll(param).flatMap((entry) => entry.split(",")).filter(Boolean);
  return (
    <CheckOption
      checked={chosen.includes(value)}
      onChange={(checked) =>
        filter((next) => {
          const left = chosen.filter((entry) => entry !== value);
          if (checked) left.push(value);
          if (left.length) next.set(param, left.join(","));
          else next.delete(param);
        })
      }
    >
      {children}
    </CheckOption>
  );
}

export function CheckOption({ name, value, checked, onChange, children }: { name?: string; value?: string; checked?: boolean; onChange?: (checked: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex h-9 items-center gap-2 text-sm max-md:h-11">
      <input type="checkbox" name={name} value={value} checked={checked} onChange={onChange ? (event) => onChange(event.target.checked) : undefined} className="size-4" />
      <span className="first-letter:uppercase">{children}</span>
    </label>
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
