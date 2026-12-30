"use client";

import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { useView } from "@/components/app/view";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";

/** Debounced, URL-synced search box. Changing the query returns to page 1. */
export function SearchInput({
  label = "Search",
  placeholder = "Search",
  param = "q",
  debounceMs = 300,
  className,
}: {
  label?: string;
  placeholder?: string;
  param?: string;
  debounceMs?: number;
  className?: string;
}) {
  const { params, filter } = useView();
  const current = params.get(param) ?? "";
  // The latest filter function: another filter may change while the person is still typing.
  const latest = useRef(filter);
  useEffect(() => {
    latest.current = filter;
  });
  // Null means "show the URL value"; it holds text only while the person is typing.
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? current;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  function change(next: string) {
    setDraft(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      latest.current((params) => {
        if (next.trim()) params.set(param, next.trim());
        else params.delete(param);
      });
      setDraft(null);
    }, debounceMs);
  }

  return (
    <div className={cn("relative w-full sm:w-72", className)}>
      <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => change(event.target.value)}
        className="pl-9"
      />
    </div>
  );
}
