"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { useView } from "@/components/app/view";
import { PageEnter, SlideMark } from "@/components/house/motion";
import type { NavItem } from "@/features/nav";

/** Settings pages share one section list: a column beside the page, or a row above it on a phone. */
export function SettingsArea({ sections, children }: { sections: NavItem[]; children: ReactNode }) {
  const pathname = usePathname();
  const { clicked, coming, leaveFor } = useView();
  const nav = useRef<HTMLElement>(null);
  // On a phone the row scrolls sideways: bring the current section into sight.
  useEffect(() => {
    const row = nav.current;
    const link = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row && link) row.scrollLeft = link.offsetLeft - (row.clientWidth - link.offsetWidth) / 2;
  }, [pathname]);
  if (!sections.some((item) => item.href === pathname)) return children;
  const current = sections.some((item) => item.href === clicked) ? clicked : pathname;
  return (
    <div className="grid gap-6 lg:grid-cols-[184px_minmax(0,1fr)] lg:gap-8">
      <nav
        ref={nav}
        aria-label="Settings"
        data-slide-track=""
        className="flex gap-1 self-start max-lg:-mx-4 max-lg:overflow-x-auto max-lg:px-4 max-lg:pb-1 lg:sticky lg:top-6 lg:flex-col"
      >
        <SlideMark className="rounded-lg bg-(--nav-active)" />
        {sections.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            onNavigate={() => leaveFor(item.href)}
            aria-current={item.href === current ? "page" : undefined}
            className="flex h-9 flex-none items-center rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:bg-(--nav-active) aria-[current=page]:text-foreground max-md:h-11"
          >
            {item.label}
          </Link>
        ))}
      </nav>
      <div className="min-w-0">
        {coming && coming !== pathname ? <PageSkeleton path={coming} /> : <PageEnter page={pathname}>{children}</PageEnter>}
      </div>
    </div>
  );
}
