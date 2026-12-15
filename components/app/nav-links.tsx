"use client";

import { LayoutDashboard, CalendarDays, CalendarCheck, Users, ListChecks, Contact, Upload, CalendarRange, Scale, CalendarClock, Settings, History, Download, Mail, Circle } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import type { NavSection } from "@/features/nav";

const icons: Record<string, typeof Circle> = {
  "/": LayoutDashboard, "/leave": CalendarCheck, "/calendar": CalendarDays,
  "/directory": Users, "/approvals": ListChecks, "/admin/staff": Contact,
  "/admin/import": Upload, "/admin/holidays": CalendarRange, "/admin/balances": Scale,
  "/admin/leave": CalendarClock, "/admin/settings": Settings, "/admin/audit": History,
  "/admin/exports": Download, "/admin/email": Mail,
};

export function NavLinks({ sections, onNavigate, badges = {} }: { sections: NavSection[]; onNavigate?: () => void; badges?: Record<string, number> }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col gap-6">
      {sections.map((section) => (
        <div key={section.label ?? "main"} className="flex flex-col gap-1">
          {section.label ? (
            <p className="px-3 pb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{section.label}</p>
          ) : null}
          {section.items.map((item) => {
            const Icon = icons[item.href] ?? Circle;
            const current = item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href} title={item.label} aria-label={item.label}
                href={item.href}
                onClick={onNavigate}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium hover:bg-accent",
                  current && "bg-accent text-accent-foreground",
                )}
              >
                <Icon size={16} aria-hidden />{item.label}
                {badges[item.href] ? (
                  <span data-badge className="ml-2 rounded-full bg-primary px-1.5 py-0.5 text-xs text-primary-foreground">
                    {badges[item.href]}
                    <span className="sr-only"> waiting</span>
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
