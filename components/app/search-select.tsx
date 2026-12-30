"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { findChoices, type Choice } from "@/components/app/choices";
import { PersonAvatar } from "@/components/app/person-avatar";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/** One choice out of many: it opens with a search. SelectField uses it for people and for long lists. */
export function SearchSelect({ id, label, value, onPick, options, invalid, describedBy, className }: { id?: string; label?: string; value: string; onPick: (value: string) => void; options: readonly Choice[]; invalid?: boolean; describedBy?: string; className?: string }) {
  const list = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [at, setAt] = useState(0);
  const chosen = options.find((option) => option.value === value);
  const people = options.some((option) => option.person);
  // "None" and "All" stay at the top, whatever is typed.
  const empty = options.filter((option) => option.value === "");
  const found = findChoices(options.filter((option) => option.value !== ""), term);
  const rows = [...empty, ...found];
  const active = rows[Math.min(at, rows.length - 1)];
  const idOf = (option: Choice) => `${list}-${option.value || "empty"}`;

  useEffect(() => {
    if (open && active) document.getElementById(idOf(active))?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the marked row changes
  }, [open, active?.value]);

  function toggle(next: boolean) {
    setOpen(next);
    setTerm("");
    if (next) setAt(Math.max(0, options.findIndex((option) => option.value === value)));
  }
  function pick(option: Choice) {
    toggle(false);
    if (option.value === value) return;
    onPick(option.value);
    // A drawer listens for this to know that closing would lose something.
    trigger.current?.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function onKeyDown(event: KeyboardEvent) {
    const last = rows.length - 1;
    const to = { ArrowDown: Math.min(last, at + 1), ArrowUp: Math.max(0, at - 1), PageDown: Math.min(last, at + 8), PageUp: Math.max(0, at - 8) }[event.key];
    if (to !== undefined) setAt(to);
    else if (event.key === "Enter") {
      if (active && !event.nativeEvent.isComposing) pick(active);
    } else return;
    event.preventDefault();
  }

  return (
    <Popover open={open} onOpenChange={toggle} modal>
      <PopoverTrigger asChild>
        <button
          ref={trigger}
          id={id}
          type="button"
          role="combobox"
          data-slot="select-trigger"
          aria-label={label}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={open ? list : undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className={cn("flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-input bg-card px-3 text-left text-sm whitespace-nowrap outline-none max-md:h-11!", className)}
        >
          <span className="flex min-w-0 items-center gap-2">
            {chosen?.person ? <PersonAvatar id={chosen.value} name={chosen.label} size="tiny" /> : null}
            <span className="truncate">{chosen?.label ?? "Choose"}</span>
          </span>
          <ChevronDown aria-hidden="true" className="size-4 flex-none opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label={people ? "Choose a person" : "Choose from the list"}
        collisionPadding={8}
        // What is typed here only searches. It is no change to the form around the field.
        onInput={(event) => event.stopPropagation()}
        className="flex max-h-[min(24rem,var(--radix-popover-content-available-height))] w-(--radix-popover-trigger-width) max-w-[calc(100vw-1rem)] min-w-[min(18rem,calc(100vw-1rem))] flex-col p-0"
      >
        <div className="relative flex-none border-b border-(--edge) p-2">
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            role="combobox"
            aria-label="Type to search"
            aria-expanded="true"
            aria-controls={list}
            aria-autocomplete="list"
            aria-activedescendant={active ? idOf(active) : undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder={people ? "Search by name or email" : "Search"}
            value={term}
            onChange={(event) => {
              const next = event.target.value;
              setTerm(next);
              // The first match, not "None" above it.
              setAt(next.trim() ? empty.length : 0);
            }}
            onKeyDown={onKeyDown}
            className="pl-9"
          />
        </div>
        <ul id={list} role="listbox" aria-label={people ? "People" : "Choices"} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1">
          {rows.map((option, index) => (
            <li
              key={option.value}
              id={idOf(option)}
              role="option"
              aria-selected={option.value === value}
              onPointerDown={(event) => event.preventDefault()}
              onPointerMove={() => setAt(index)}
              onClick={() => pick(option)}
              className={cn("flex min-h-9 cursor-default items-center gap-2.5 rounded-md px-2 py-1 text-sm max-md:min-h-11", option === active && "bg-accent")}
            >
              {option.person ? <PersonAvatar id={option.value} name={option.label} size="small" /> : null}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{option.label}</span>
                {option.person?.detail ? <span className="block truncate text-xs leading-4 text-muted-foreground">{option.person.detail}</span> : null}
              </span>
              {option.value === value ? <Check aria-hidden="true" className="size-4 flex-none text-muted-foreground" /> : null}
            </li>
          ))}
        </ul>
        <p role="status" className={found.length === 0 && term.trim() ? "flex-none px-3 pt-1 pb-3 text-sm text-muted-foreground" : "sr-only"}>
          {!term.trim() ? "" : found.length === 0 ? `${people ? "No one" : "Nothing"} matches “${term.trim()}”` : `${found.length} found`}
        </p>
      </PopoverContent>
    </Popover>
  );
}
