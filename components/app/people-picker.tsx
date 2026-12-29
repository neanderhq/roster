"use client";

import { useId, useMemo, useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export type PickedPerson = { id: string; name: string; status?: string };
const SHOWN = 50;

/** Everyone, or the people chosen by name. Choosing nobody means everyone. */
export function PeoplePicker({ people, value, onChange, max, className }: { people: PickedPerson[]; value: string[]; onChange: (ids: string[]) => void; max: number; className?: string }) {
  const list = useId();
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [at, setAt] = useState(0);
  const chosen = useMemo(() => new Set(value), [value]);
  const matches = useMemo(() => {
    const words = term.trim().toLowerCase().split(/\s+/);
    return people.filter((person) => words.every((word) => person.name.toLowerCase().includes(word)));
  }, [people, term]);
  const rows = matches.slice(0, SHOWN);
  const active = rows[Math.min(at, rows.length - 1)];
  const full = value.length >= max;
  const label = value.length === 0 ? "All employees" : `${value.length} ${value.length === 1 ? "employee" : "employees"}`;

  function toggle(id: string) {
    if (chosen.has(id)) onChange(value.filter((other) => other !== id));
    else if (!full) onChange([...value, id]);
  }
  function move(next: number) {
    const index = Math.max(0, Math.min(rows.length - 1, next));
    setAt(index);
    document.getElementById(`${list}-${rows[index]?.id}`)?.scrollIntoView({ block: "nearest" });
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setTerm("");
        setAt(0);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          data-slot="select-trigger"
          aria-label={`Employees: ${label}`}
          className={cn("flex h-9 items-center justify-between gap-2 border border-input bg-card px-3 text-sm whitespace-nowrap outline-none max-md:h-11", className)}
        >
          {label}
          <ChevronDown aria-hidden="true" className="size-4 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-[min(20rem,calc(100vw-2rem))] flex-col gap-2 p-2">
        <Input
          role="combobox"
          aria-label="Find an employee"
          aria-expanded="true"
          aria-controls={list}
          aria-activedescendant={active ? `${list}-${active.id}` : undefined}
          autoComplete="off"
          placeholder="Search by name"
          value={term}
          onChange={(event) => {
            setTerm(event.target.value);
            setAt(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") move(at + 1);
            else if (event.key === "ArrowUp") move(at - 1);
            else if (event.key === "Enter") {
              if (active) toggle(active.id);
            } else return;
            event.preventDefault();
          }}
        />
        <ul id={list} role="listbox" aria-label="Employees" aria-multiselectable="true" className="max-h-64 overflow-y-auto">
          {rows.map((person, index) => (
            <li
              key={person.id}
              id={`${list}-${person.id}`}
              role="option"
              aria-selected={chosen.has(person.id)}
              aria-disabled={(full && !chosen.has(person.id)) || undefined}
              onPointerDown={(event) => event.preventDefault()}
              onPointerMove={() => setAt(index)}
              onClick={() => toggle(person.id)}
              className={cn("flex min-h-9 cursor-default items-center gap-2 rounded-md px-2 text-sm max-md:min-h-11 aria-disabled:opacity-50", person === active && "bg-accent")}
            >
              <Check aria-hidden="true" className={cn("size-4 flex-none", !chosen.has(person.id) && "invisible")} />
              <span className="min-w-0 flex-1 truncate">{person.name}</span>
              {person.status === "deactivated" ? <span className="text-xs text-muted-foreground">Deactivated</span> : null}
            </li>
          ))}
        </ul>
        <p role="status" className={cn("px-2 pb-1 text-xs text-muted-foreground", rows.length > 0 && matches.length <= SHOWN && !full && "sr-only")}>
          {rows.length === 0 ? `No one matches “${term.trim()}”` : full ? `${max} is the most you can choose. For more, take all employees.` : matches.length > SHOWN ? `Showing ${SHOWN} of ${matches.length}. Search to find others.` : `${matches.length} found`}
        </p>
      </PopoverContent>
    </Popover>
  );
}

/** The chosen people, each with a button that takes them out again. */
export function PickedPeople({ people, value, onChange }: { people: PickedPerson[]; value: string[]; onChange: (ids: string[]) => void }) {
  if (value.length === 0) return null;
  const names = new Map(people.map((person) => [person.id, person.name]));
  return (
    <ul aria-label="Chosen employees" className="flex max-h-32 flex-wrap items-center gap-1.5 overflow-y-auto">
      {value.map((id) => (
        <li key={id} className="flex items-center gap-1 rounded-md bg-muted py-0.5 pr-0.5 pl-2 text-sm">
          <span className="max-w-52 truncate">{names.get(id) ?? id}</span>
          <button type="button" aria-label={`Remove ${names.get(id) ?? id}`} onClick={() => onChange(value.filter((other) => other !== id))} className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
            <X aria-hidden="true" className="size-3.5" />
          </button>
        </li>
      ))}
      <li>
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange([])}>All employees</Button>
      </li>
    </ul>
  );
}
