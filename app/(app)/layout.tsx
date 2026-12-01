import type { ReactNode } from "react";
import Link from "next/link";
import { MobileMenu } from "@/components/app/mobile-menu";
import { NavLinks } from "@/components/app/nav-links";
import { SkipLink } from "@/components/app/skip-link";
import { UserMenu } from "@/components/app/user-menu";
import { approvalCount } from "@/features/approvals/queries";
import { navFor, ROLE_LABELS } from "@/features/nav";
import { requireUser } from "@/lib/authz/viewer";
import { getEnv } from "@/lib/env";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const viewer = await requireUser();
  const sections = navFor(viewer.role);
  const waiting = await approvalCount(viewer);
  const badges: Record<string, number> = waiting > 0 ? { "/approvals": waiting } : {};
  return (
    <div className="flex min-h-dvh">
      <SkipLink />
      <aside className="hidden w-60 shrink-0 flex-col gap-6 border-r p-4 lg:flex">
        <Link href="/" className="px-3 text-lg font-semibold tracking-tight">
          Roster
        </Link>
        <NavLinks sections={sections} badges={badges} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center gap-2 border-b px-4">
          <MobileMenu sections={sections} badges={badges} />
          <span className="font-semibold lg:hidden">Roster</span>
          <div className="ml-auto">
            <UserMenu name={viewer.name} email={viewer.email} roleLabel={ROLE_LABELS[viewer.role]} />
          </div>
        </header>
        {getEnv().MAINTENANCE_MODE === "1" ? (
          <p role="status" className="border-b bg-amber-50 px-4 py-2 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-50">
            Roster is read-only for maintenance. You can look things up, but changes are paused.
          </p>
        ) : null}
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 sm:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}
