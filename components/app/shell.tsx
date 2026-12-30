"use client";

import Link from "next/link";
import { useSelectedLayoutSegments } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { CalendarDays, ClipboardList, Contact, House, Scale, Settings, Stamp, TreePalm, type LucideIcon } from "lucide-react";
import { BrandIcon, PRODUCT_NAME } from "@/components/app/brand";
import { usePicture } from "@/components/app/person-avatar";
import { PageLoader } from "@/components/app/page-loader";
import { RecordNameProvider, useRecordName } from "@/components/app/record-name";
import { SettingsArea } from "@/components/app/settings-area";
import { SkipLink } from "@/components/app/skip-link";
import { KeepWarm, useView, ViewProvider } from "@/components/app/view";
import { AppShell } from "@/components/house/app-shell";
import { PageEnter } from "@/components/house/motion";
import type { NavItem, NavSection } from "@/features/nav";

const ICONS: Record<string, LucideIcon> = {
  "/": House,
  "/leave": TreePalm,
  "/calendar": CalendarDays,
  "/directory": Contact,
  "/approvals": Stamp,
  "/admin/leave": ClipboardList,
  "/admin/balances": Scale,
};

const SETTINGS_HOME = "/settings/profile";

export type ShellAccount = { id: string; name: string; email: string; role: string };
type Props = {
  company: { name: string; logo: string | null };
  sections: NavSection[];
  /** The sections of Settings in their groups. */
  settings: NavSection[];
  /** Requests waiting for this person, shown beside Approvals. */
  waiting: number;
  account: ShellAccount;
  notice?: ReactNode;
  /** A short form with its own address, over the page it was opened from. */
  drawer?: ReactNode;
  children: ReactNode;
};

const within = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));

export function Shell(props: Props) {
  return (
    <RecordNameProvider>
      {/* No Suspense here: with one, the answer starts before a page's access check, and a refused viewer gets 200 instead of 404. */}
      <ViewProvider>
        <KeepWarm />
        <Frame {...props} />
      </ViewProvider>
    </RecordNameProvider>
  );
}

function Frame({ company, sections, settings, waiting, account, notice, drawer, children }: Props) {
  // The page in the content area. An open drawer changes the address, but not the page behind it.
  const pathname = `/${useSelectedLayoutSegments().filter((segment) => !segment.startsWith("(")).join("/")}`;
  const record = useRecordName();
  const picture = usePicture(account.id);
  const signOutForm = useRef<HTMLFormElement>(null);
  const [signingOut, setSigningOut] = useState(false);

  // The highlight answers a click at once; a slow page shows the logo until it has loaded.
  const { clicked, coming, leaveFor } = useView();
  const pages = settings.flatMap((group) => group.items);
  const isSetting = (path: string) => pages.some((item) => within(path, item.href));
  const loading = coming && !(isSetting(coming) && isSetting(pathname)) ? coming : null;
  const shown = coming ?? pathname;

  const setting = pages.find((item) => within(shown, item.href));
  const destinationOf = (path: string) =>
    isSetting(path) ? SETTINGS_HOME : sections.flatMap((section) => section.items).find((item) => within(path, item.href))?.href;

  const crumbs = crumbsFor(shown, sections, setting, record);

  return (
    <>
      <SkipLink />
      <form ref={signOutForm} method="post" action="/sign-out" hidden />
      <AppShell
        brand={{ name: PRODUCT_NAME, href: "/", mark: <BrandIcon /> }}
        workspace={{ name: company.name, logo: company.logo ?? undefined }}
        groups={sections.map((section) => ({
          caption: section.label,
          items: section.items.map((item) => ({
            ...item,
            icon: ICONS[item.href] ?? House,
            count: item.href === "/approvals" && waiting > 0 ? waiting : undefined,
          })),
        }))}
        manage={[{ href: SETTINGS_HOME, label: "Settings", icon: Settings }]}
        account={{
          ...account,
          image: picture,
          page: { href: SETTINGS_HOME, label: "Profile" },
          signingOut,
          signOut: () => {
            setSigningOut(true);
            signOutForm.current?.requestSubmit();
          },
        }}
        current={destinationOf(clicked ?? pathname) ?? pathname}
        crumbs={crumbs}
        link={Link}
        onNavigate={(_event, href) => leaveFor(href)}
      >
        <div id="main" tabIndex={-1}>
          {notice}
          {/* The settings sections share one page, so the list beside them stays still. */}
          {loading ? (
            <SettingsArea groups={settings} at={loading}><PageLoader path={loading} /></SettingsArea>
          ) : (
            <PageEnter page={setting ? SETTINGS_HOME : pathname}><SettingsArea groups={settings} at={pathname}>{children}</SettingsArea></PageEnter>
          )}
        </div>
        {drawer}
      </AppShell>
    </>
  );
}

type Crumb = { label: string; href?: string };

function crumbsFor(pathname: string, sections: NavSection[], setting: NavItem | undefined, record: string | null): Crumb[] {
  if (setting) return [{ label: "Manage" }, { label: "Settings", href: SETTINGS_HOME }, { label: setting.label }];
  for (const section of sections) {
    const item = section.items.find((candidate) => within(pathname, candidate.href));
    if (!item) continue;
    const crumbs: Crumb[] = [{ label: section.label }, { label: item.label, href: item.href }];
    const rest = pathname.slice(item.href.length).split("/").filter(Boolean);
    if (item.href === "/" || rest.length === 0) return crumbs;
    if (rest[0] === "new") return [...crumbs, { label: "Request leave" }];
    const name = record ?? (item.href === "/leave" ? "Request" : "Profile");
    if (rest[1] === "edit") return [...crumbs, { label: name, href: `${item.href}/${rest[0]}` }, { label: "Edit" }];
    return [...crumbs, { label: name }];
  }
  return [{ label: "Workspace" }, { label: "Page not found" }];
}
