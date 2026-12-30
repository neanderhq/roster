"use client";

import { createContext, startTransition, use, useEffect, useMemo, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams, useSelectedLayoutSegments } from "next/navigation";
import { PrefetchKind } from "next/dist/client/components/router-reducer/router-reducer-types";
import { RowsSkeleton } from "@/components/app/rows-skeleton";
import { lastChange } from "@/lib/reach";
import { cn } from "@/lib/utils";

/*
 * Tabs and filters of a page live in its address. The control answers at once; the toolbar stays
 * where it is and only `Results` changes while the server answers.
 */
type Target = { href: string; kind: "tab" | "filter" };
type View = {
  /** The destination just clicked, and the same once it takes long enough to show the loading logo. */
  clicked: string | null;
  coming: string | null;
  leaveFor: (href: string) => void;
  /** A drawer with its own address lies over the page. */
  covered: boolean;
  /** The page in the content area and its search, also while a drawer changes the address. */
  page: { path: string; search: string };
  target: Target | null;
  params: URLSearchParams;
  openTab: (href: string) => void;
  filter: (change: (params: URLSearchParams) => void) => void;
};

const ViewContext = createContext<View | null>(null);

export function ViewProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const address = usePathname();
  const query = useSearchParams().toString();
  const path = `/${useSelectedLayoutSegments().filter((segment) => !segment.startsWith("(")).join("/")}`;
  const covered = decodeURIComponent(path) !== decodeURIComponent(address);
  // The filters and tabs of the page behind keep what they show while a drawer has the address.
  const [page, setPage] = useState({ path, search: covered ? "" : query });
  if (page.path !== path || (!covered && page.search !== query)) setPage({ path, search: covered ? "" : query });
  const { path: pathname, search } = page;
  const [, start] = useTransition();
  const [target, setTarget] = useOptimistic<Target | null>(null);

  const [clicked, leaveFor] = useState<string | null>(null);
  const [seen, setSeen] = useState({ pathname, visit: 0 });
  if (seen.pathname !== pathname) {
    setSeen({ pathname, visit: seen.visit + 1 });
    leaveFor(null);
  }
  // Pages loaded ahead show at once. Otherwise the shape of the next page replaces the old one, never the old data under a new title.
  // The wait belongs to one click on one visit: a timer that ends just as the page arrives must not bring the logo back.
  const { visit } = seen;
  const [late, setLate] = useState<{ href: string; visit: number } | null>(null);
  const coming = clicked && clicked !== pathname && late?.href === clicked && late.visit === visit ? clicked : null;
  useEffect(() => {
    if (!clicked || clicked === pathname) return;
    const timer = setTimeout(() => setLate({ href: clicked, visit }), 120);
    return () => clearTimeout(timer);
  }, [clicked, pathname, visit]);

  const view = useMemo<View>(() => {
    const shown = target && target.href.split("?")[0] === pathname ? (target.href.split("?")[1] ?? "") : search;
    return {
      clicked,
      coming,
      leaveFor,
      covered,
      page,
      target,
      params: new URLSearchParams(shown),
      openTab: (href) =>
        start(() => {
          setTarget({ href, kind: "tab" });
          router.push(href, { scroll: false });
        }),
      filter: (change) => {
        // Built on the choice made a moment ago, so two quick changes both count.
        const params = new URLSearchParams(shown);
        change(params);
        params.delete("page");
        const query = params.toString();
        const href = query ? `${pathname}?${query}` : pathname;
        start(() => {
          setTarget({ href, kind: "filter" });
          router.replace(href, { scroll: false });
        });
      },
    };
  }, [clicked, coming, covered, page, target, pathname, search, router, setTarget]);

  return <ViewContext value={view}>{children}</ViewContext>;
}

export function useView(): View {
  const view = use(ViewContext);
  if (!view) throw new Error("useView needs a ViewProvider");
  return view;
}

/** What the tabs and filters above it change. Another tab shows its shape at once; a narrower list dims if it takes a moment. */
export function Results({ className, keep = false, children }: { className?: string; /** Another tab is the same picture, moved: keep it in place instead of showing a shape. */ keep?: boolean; children: ReactNode }) {
  const { target } = useView();
  if (target?.kind === "tab" && !keep) return <RowsSkeleton />;
  return (
    <div aria-busy={target ? true : undefined} className={cn("transition-opacity duration-150", target && "opacity-50 delay-150", className)}>
      {children}
    </div>
  );
}

const KEPT = 4;
const FRESH_MS = 15_000;

/**
 * Keeps moving around instant. A link loads its page when it is pointed at or focused, and the last few
 * pages stay loaded. A page shown from memory is refreshed quietly behind. Everything is dropped on
 * sign-out, which leaves the document. The server checks access on every request, as always.
 */
export function KeepWarm() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const { covered } = useView();
  const here = search ? `${pathname}?${search}` : pathname;
  const visited = useRef(new Map<string, number>());

  useEffect(() => {
    // A drawer belongs to the page behind it, so its address is not a page to keep.
    if (covered) return;
    const pages = visited.current;
    const before = pages.get(here);
    pages.delete(here);
    pages.set(here, Date.now());
    for (const old of pages.keys()) if (pages.size > KEPT) pages.delete(old);

    const keep = (href: string) =>
      router.prefetch(href, {
        kind: PrefetchKind.FULL,
        // After a save or a quiet refresh the kept pages are out of date: load them again.
        onInvalidate: () => setTimeout(() => pages.has(href) && keep(href), 500),
      });
    const timer = setTimeout(() => {
      if (before !== undefined && (before < lastChange() || Date.now() - before > FRESH_MS)) startTransition(() => router.refresh());
      keep(here);
    }, 300);
    return () => clearTimeout(timer);
  }, [here, covered, router]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const intent = (event: Event) => {
      const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
      clearTimeout(timer);
      if (!link || link.origin !== location.origin || link.pathname.startsWith("/api/") || link.hash || link.hasAttribute("download")) return;
      // A pointer passing over a list on its way elsewhere loads nothing.
      timer = setTimeout(() => router.prefetch(link.pathname + link.search, { kind: PrefetchKind.FULL }), 60);
    };
    document.addEventListener("pointerover", intent, { passive: true });
    document.addEventListener("focusin", intent);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", intent);
      document.removeEventListener("focusin", intent);
    };
  }, [router]);

  return null;
}
