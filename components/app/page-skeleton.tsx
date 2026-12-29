"use client";

import { usePathname } from "next/navigation";
import { Rows } from "@/components/app/rows-skeleton";
import { PageSkeleton as Loader, Shimmer } from "@/components/house/motion";

type Shape = "cards" | "list" | "form" | "record";
/** Titles that are known before the page answers. They match each page's own heading. */
const PAGES: Record<string, { title?: string; shape: Shape; tools?: boolean }> = {
  "/": { shape: "cards" },
  "/account": { title: "Your account", shape: "form" },
  "/leave": { title: "My leave", shape: "list", tools: true },
  "/calendar": { title: "Calendar", shape: "list", tools: true },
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
          <Shimmer className="mt-1 h-5 w-72 max-w-full rounded-lg" />
        </div>
      </div>
      {tools ? (
        <div className="flex gap-2 pb-4">
          <Shimmer className="h-9 w-72 max-w-1/2 rounded-lg" />
          <Shimmer className="h-9 w-36 rounded-lg" />
        </div>
      ) : null}
      {shape === "cards" ? (
        <div className="flex flex-col gap-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <Shimmer className="h-30 rounded-[14px]" />
            <Shimmer className="h-30 rounded-[14px]" />
            <Shimmer className="h-30 rounded-[14px]" />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Rows count={4} />
            <Rows count={4} />
          </div>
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
