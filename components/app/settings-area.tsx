"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { Building2, CalendarDays, CircleUserRound, FileDown, History, KeyRound, Mail, Settings2, SunMoon, type LucideIcon } from "lucide-react";
import { PageLoader } from "@/components/app/page-loader";
import { useView } from "@/components/app/view";
import { PageEnter, SlideMark } from "@/components/house/motion";
import type { NavSection } from "@/features/nav";

const ICONS: Record<string, LucideIcon> = {
  "/settings/profile": CircleUserRound,
  "/settings/password": KeyRound,
  "/settings/appearance": SunMoon,
  "/admin/settings": Settings2,
  "/admin/departments": Building2,
  "/admin/holidays": CalendarDays,
  "/admin/exports": FileDown,
  "/admin/email": Mail,
  "/admin/audit": History,
};

/**
 * The frame of Settings: its title, and one list of sections beside the page, or a row above it up to
 * 1100 px wide, where a table beside the list would be cut off. Any other address shows its page alone. `at` is the address of the page inside.
 */
export function SettingsArea({ groups, at, children }: { groups: NavSection[]; at: string; children: ReactNode }) {
  const sections = groups.flatMap((group) => group.items);
  const { clicked, coming, leaveFor } = useView();
  const nav = useRef<HTMLElement>(null);
  // The row scrolls sideways: bring the current section into sight.
  useEffect(() => {
    const row = nav.current;
    const link = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row && link) row.scrollLeft = link.offsetLeft - (row.clientWidth - link.offsetWidth) / 2;
  }, [at]);
  if (!sections.some((item) => item.href === at)) return children;
  const current = sections.some((item) => item.href === clicked) ? clicked : at;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-6 min-[1101px]:grid-cols-[200px_minmax(0,1fr)]">
      <h1 className="text-2xl leading-8 font-semibold tracking-[-.025em] min-[1101px]:col-span-2">Settings</h1>
      {/* The gliding highlight makes the list its own frame, so what sticks is a box around it. */}
      <div className="min-w-0 self-start min-[1101px]:sticky min-[1101px]:top-[77px]">
        <nav
          ref={nav}
          aria-label="Settings"
          data-slide-track=""
          className="flex gap-0.5 max-[1101px]:-mx-4 max-[1101px]:-my-1 max-[1101px]:overflow-x-auto max-[1101px]:overflow-y-hidden max-[1101px]:px-4 max-[1101px]:py-1 max-[1101px]:[scrollbar-width:none] min-[1101px]:flex-col min-[1101px]:gap-5"
        >
          <SlideMark className="rounded-lg bg-(--nav-active)" />
          {groups.map((group) => (
            <div key={group.label} role="group" aria-label={group.label} className="flex flex-none gap-0.5 min-[1101px]:flex-col">
              <p aria-hidden="true" className="px-3 pb-1 text-xs leading-5 font-medium text-muted-foreground max-[1101px]:hidden">{group.label}</p>
              {group.items.map((item) => {
                const Icon = ICONS[item.href] ?? Settings2;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onNavigate={() => leaveFor(item.href)}
                    aria-current={item.href === current ? "page" : undefined}
                    className="flex h-9 flex-none items-center gap-2.5 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:bg-(--nav-active) aria-[current=page]:text-foreground max-[1101px]:h-11"
                  >
                    <Icon aria-hidden="true" className="size-4 flex-none" />
                    {item.label}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </div>
      <div className="min-w-0 [--loader-height:50dvh]">
        {coming && coming !== at ? <PageLoader path={coming} /> : <PageEnter page={at}>{children}</PageEnter>}
      </div>
    </div>
  );
}
