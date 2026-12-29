"use client";

import Link from "next/link";
import { useView } from "@/components/app/view";
import { SlideMark } from "@/components/house/motion";

export type Segment = { href: string; label: string; count?: number; current: boolean };

/** One choice out of a few views, each with its own address. The highlight glides to the chosen one. */
export function Segments({ label, items }: { label: string; items: Segment[] }) {
  const { target, openTab } = useView();
  const next = target?.kind === "tab" && items.some((item) => item.href === target.href) ? target.href : null;
  return (
    <nav aria-label={label} className="min-w-0 max-w-full overflow-x-auto">
      <div data-slide-track="" className="inline-flex h-9 w-fit items-center rounded-lg bg-muted p-0.5 max-md:h-12">
        <SlideMark className="rounded-md bg-background shadow-sm dark:bg-(--button)" />
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            scroll={false}
            // Neighbouring tabs load ahead, so switching shows them at once.
            prefetch
            onNavigate={(event) => {
              event.preventDefault();
              openTab(item.href);
            }}
            aria-current={(next ? item.href === next : item.current) ? "page" : undefined}
            className="inline-flex h-8 min-w-11 flex-none items-center justify-center rounded-md px-3 text-sm font-medium whitespace-nowrap text-[#5f5f5f] transition-colors hover:text-foreground aria-[current=page]:bg-background aria-[current=page]:text-foreground aria-[current=page]:shadow-sm max-md:h-11 dark:text-muted-foreground dark:aria-[current=page]:bg-(--button)"
          >
            {item.label}
            {item.count === undefined ? null : <span data-count-badge="">{item.count > 99 ? "99+" : item.count}</span>}
          </Link>
        ))}
      </div>
    </nav>
  );
}
