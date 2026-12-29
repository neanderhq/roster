"use client";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useView } from "@/components/app/view";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { RANGE_COOKIE, type RangeId } from "@/features/calendar/range";

/** Moves the days in place: the rows stay on screen until the new ones are there. */
function Move({ href, label, icon = false, children }: { href: string; label?: string; icon?: boolean; children: ReactNode }) {
  const { openTab } = useView();
  return (
    <Button asChild variant="outline" size={icon ? "icon" : "default"}>
      <Link
        href={href}
        prefetch
        scroll={false}
        aria-label={label}
        onNavigate={(event) => {
          event.preventDefault();
          openTab(href);
        }}
      >
        {children}
      </Link>
    </Button>
  );
}

export function Steps({ previous, today, next, unit }: { previous: string; today: string; next: string; unit: string }) {
  return (
    <nav aria-label="Days shown" className="flex items-center gap-2">
      <Move href={today}>Today</Move>
      <Move href={previous} label={`Previous ${unit}`} icon>
        <ChevronLeft aria-hidden="true" />
      </Move>
      <Move href={next} label={`Next ${unit}`} icon>
        <ChevronRight aria-hidden="true" />
      </Move>
    </nav>
  );
}

export function AwayOnly() {
  const { params, filter } = useView();
  return (
    <label className="flex h-9 items-center gap-2 text-sm whitespace-nowrap max-md:h-11">
      <Switch checked={params.get("away") === "1"} onCheckedChange={(on) => filter((next) => (on ? next.set("away", "1") : next.delete("away")))} />
      Only people away
    </label>
  );
}

/** Keeps the chosen range for the next visit. Pages loaded ahead with the old one are dropped. */
export function RememberRange({ viewerId, range }: { viewerId: string; range: RangeId }) {
  const router = useRouter();
  useEffect(() => {
    const entry = `${RANGE_COOKIE}=${encodeURIComponent(`${viewerId}|${range}`)}`;
    if (document.cookie.split("; ").includes(entry)) return;
    document.cookie = `${entry}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  }, [viewerId, range, router]);
  return null;
}
