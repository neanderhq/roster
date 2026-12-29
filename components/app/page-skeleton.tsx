"use client";

import { usePathname } from "next/navigation";
import { Rows } from "@/components/app/rows-skeleton";
import { PageSkeleton as Loader, Shimmer } from "@/components/house/motion";

type Shape = "home" | "timeline" | "list" | "form" | "record";
/** Titles that are known before the page answers. They match each page's own heading. */
const PAGES: Record<string, { title?: string; shape: Shape; tools?: boolean }> = {
  "/": { shape: "home" },
  "/account": { title: "Your account", shape: "form" },
  "/leave": { title: "My leave", shape: "list", tools: true },
  "/calendar": { title: "Calendar", shape: "timeline", tools: true },
  "/directory": { title: "Directory", shape: "list", tools: true },
  "/approvals": { title: "Approvals", shape: "list", tools: true },
  "/admin/staff": { title: "Staff", shape: "list", tools: true },
  "/admin/leave": { title: "Leave overview", shape: "list", tools: true },
  "/admin/balances": { title: "Balances", shape: "list", tools: true },
  "/admin/settings": { title: "Settings", shape: "form" },
  "/admin/departments": { title: "Departments", shape: "list" },
  "/admin/holidays": { title: "Holidays", shape: "list", tools: true },
  "/admin/import": { title: "Import staff", shape: "form" },
  "/admin/exports": { title: "Exports", shape: "form" },
  "/admin/email": { title: "Email delivery", shape: "list" },
  "/admin/audit": { title: "Audit log", shape: "list", tools: true },
};

/** A heading with a few people or requests under it, without a box. */
function Lines({ count }: { count: number }) {
  return (
    <div className="min-w-0">
      <Shimmer className="h-5 w-28 rounded" />
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="mt-4 flex items-center gap-3">
          <Shimmer className="size-8 rounded-full" />
          <Shimmer className="h-4 w-48 max-w-2/3 rounded" />
        </div>
      ))}
    </div>
  );
}

/** The loading state of every signed-in page: its title and the shape of what is coming. */
export function PageSkeleton({ path }: { path?: string }) {
  const address = usePathname();
  const pathname = path ?? address;
  const { title, shape, tools } = PAGES[pathname] ?? { shape: "record" as const };
  return (
    <Loader label={title ? `Loading ${title}` : "Loading"}>
      <div data-page-heading="">
        <div>
          {title ? <p className="text-2xl leading-8 font-semibold tracking-[-.025em]">{title}</p> : <Shimmer className="h-8 w-48 rounded-lg" />}
          {shape === "home" ? null : <Shimmer className="mt-1 h-5 w-72 max-w-full rounded-lg" />}
        </div>
      </div>
      {tools ? (
        <div className="flex gap-2 pb-4">
          <Shimmer className="h-9 w-72 max-w-1/2 rounded-lg" />
          <Shimmer className="h-9 w-36 rounded-lg" />
        </div>
      ) : null}
      {shape === "home" ? (
        <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="flex min-w-0 flex-col gap-10">
            <Lines count={3} />
            <div>
              <Shimmer className="h-5 w-24 rounded" />
              <Shimmer className="mt-3 h-10 w-64 max-w-full rounded-lg" />
              <Shimmer className="mt-4 h-4 w-80 max-w-full rounded" />
            </div>
          </div>
          <Lines count={4} />
        </div>
      ) : null}
      {shape === "timeline" ? (
        <div data-table-frame="" className="overflow-clip">
          {Array.from({ length: 9 }, (_, row) => (
            <div key={row} className="grid grid-cols-[7.5rem_repeat(3,minmax(0,1fr))] border-t border-(--edge) first:border-t-0 sm:grid-cols-[14rem_repeat(7,minmax(0,1fr))]">
              <div className="flex h-12 items-center px-4 sm:px-6">
                <Shimmer className="h-4 w-28 max-w-full rounded" />
              </div>
              {Array.from({ length: 7 }, (_, day) => (
                <div key={day} className="flex items-center justify-center border-l border-(--edge) max-sm:nth-[n+5]:hidden">
                  {row === 0 ? <Shimmer className="h-4 w-8 rounded" /> : null}
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : null}
      {shape === "list" ? <Rows /> : null}
      {shape === "record" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Rows count={4} />
          <Rows count={4} />
        </div>
      ) : null}
      {shape === "form" ? (
        <div data-panel="" className="flex max-w-2xl flex-col gap-5 p-6">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex flex-col gap-2">
              <Shimmer className="h-4 w-32 rounded" />
              <Shimmer className="h-9 w-full rounded-lg" />
            </div>
          ))}
        </div>
      ) : null}
    </Loader>
  );
}
