"use client";

import { useLayoutEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { BrandIcon } from "@/components/app/brand";
import { LogoLoader } from "@/components/house/loader";

/** Read out while the page loads. */
const TITLES: Record<string, string> = {
  "/": "Dashboard",
  "/settings/profile": "Profile",
  "/settings/password": "Password",
  "/settings/appearance": "Appearance",
  "/leave": "My leave",
  "/calendar": "Calendar",
  "/directory": "Directory",
  "/approvals": "Approvals",
  "/admin/leave": "Leave overview",
  "/admin/balances": "Balances",
  "/admin/settings": "General",
  "/admin/departments": "Departments",
  "/admin/holidays": "Holidays",
  "/admin/exports": "Exports",
  "/admin/email": "Email",
  "/admin/audit": "Audit log",
};

/** When the heart last began, and when it was last seen. */
let beat = { from: 0, until: 0 };

/**
 * The product's logo with a quiet heartbeat, in the middle of whatever is still loading. The shell shows one
 * at the click and the page's own follows it: that one goes on with the same beat instead of starting again.
 */
export function Heartbeat({ label, small = false, className }: { label: string; small?: boolean; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const now = Number(document.timeline.currentTime ?? 0);
    const goesOn = beat.until > 0 && now - beat.until < 500;
    if (!goesOn) beat = { from: now, until: 0 };
    for (const animation of ref.current?.getAnimations({ subtree: true }) ?? []) {
      if (animation instanceof CSSAnimation && animation.animationName.startsWith("heart-")) animation.startTime = beat.from;
      else if (goesOn) animation.finish();
    }
    return () => {
      beat.until = Number(document.timeline.currentTime ?? 0);
    };
  }, []);
  return (
    <div ref={ref} data-page-loader="" className={`grid place-items-center overflow-clip ${className ?? ""}`}>
      <LogoLoader
        label={label}
        size={small ? "small" : "default"}
        mark={<span className="grid size-full place-items-center bg-(--product-mark) text-white [&_svg]:size-1/2"><BrandIcon /></span>}
      />
    </div>
  );
}

/** The loading state of every signed-in page. The side panel and the header stay. */
export function PageLoader({ path }: { path?: string }) {
  const address = usePathname();
  const title = TITLES[path ?? address];
  return <Heartbeat label={title ? `Loading ${title}` : "Loading"} className="min-h-(--loader-height,calc(100dvh-12rem))" />;
}
