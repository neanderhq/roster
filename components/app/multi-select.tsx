"use client";

import { Check, ChevronDown } from "lucide-react";
import type { Choice } from "@/components/app/choices";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/** A short list to tick several of. It stays open while ticking; choosing nothing means all. */
export function MultiSelect({
  name,
  label,
  all,
  many,
  options,
  value,
  onChange,
  className,
}: {
  /** Also sends the choice with a plain form, such as a download. */
  name?: string;
  label: string;
  /** What the closed field says for no choice, "All statuses", and after a number, "2 statuses". */
  all: string;
  many: string;
  options: readonly Choice[];
  value: string[];
  onChange: (value: string[]) => void;
  className?: string;
}) {
  const chosen = options.filter((option) => value.includes(option.value));
  const shown = chosen.length === 0 ? all : chosen.length === 1 ? chosen[0]!.label : `${chosen.length} ${many}`;
  return (
    <>
      {name && chosen.length > 0 ? <input type="hidden" name={name} value={chosen.map((option) => option.value).join(",")} /> : null}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            data-slot="select-trigger"
            aria-label={`${label}: ${shown}`}
            className={cn("flex h-9 items-center justify-between gap-2 border border-input bg-card px-3 text-sm whitespace-nowrap outline-none max-md:h-11", className)}
          >
            {shown}
            <ChevronDown aria-hidden="true" className="size-4 opacity-50" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" aria-label={label} className="min-w-(--radix-dropdown-menu-trigger-width)">
          {options.map((option) => {
            const on = value.includes(option.value);
            return (
              <DropdownMenuCheckboxItem
                key={option.value}
                checked={on}
                onSelect={(event) => event.preventDefault()}
                // In the order of the list, so the same choice always has the same address.
                onCheckedChange={(next) => onChange(options.map((other) => other.value).filter((other) => (other === option.value ? next : value.includes(other))))}
                className="min-h-9 pl-2 max-md:min-h-11 [&>span:first-child]:hidden"
              >
                <span aria-hidden="true" className={cn("grid size-4 flex-none place-items-center rounded-[4px] border", on ? "border-primary bg-primary text-primary-foreground" : "border-(--field-focus)")}>
                  {on ? <Check className="size-3.5" /> : null}
                </span>
                {option.label}
              </DropdownMenuCheckboxItem>
            );
          })}
          {chosen.length > 0 ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => onChange([])} className="min-h-9 max-md:min-h-11">
                Clear
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
