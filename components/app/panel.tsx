import type { ReactNode } from "react";
import { PanelHeading } from "@/components/house/app-shell";
import { cn } from "@/lib/utils";

const slug = (title: string) => `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-heading`;

/** One titled card. Lists and tables sit flush under the title; put anything else in a PanelBody. */
export function Panel({ title, description, action, className, children }: { title: string; description?: ReactNode; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section data-panel="" aria-labelledby={slug(title)} className={cn("min-w-0", className)}>
      <PanelHeading id={slug(title)} title={title} description={description}>
        {action}
      </PanelHeading>
      {children}
    </section>
  );
}

export function PanelBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("border-t border-(--edge) px-6 py-5 text-sm", className)}>{children}</div>;
}

/** The rows of a panel. A row that opens something carries `rowLink` on its link. */
export const rowClass = "relative transition-colors has-[a]:hover:bg-accent/60";
export const rowLink = "font-medium after:absolute after:inset-0";

/** Facts about a record: a muted label with its value, two columns where there is room. */
export function Facts({ row, children }: { /** A full-width box has room for four side by side. */ row?: boolean; children: ReactNode }) {
  return <dl className={cn("grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2", row && "lg:grid-cols-4")}>{children}</dl>;
}

export function Fact({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={cn("min-w-0", wide && "sm:col-span-full")}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm break-words">{children}</dd>
    </div>
  );
}

type Total = {
  label: string;
  value: number;
  /** Says that this number counts days, beside others that do not. */
  days?: boolean;
  /** Colours the number while it is above zero, because someone has to act on it. */
  alert?: "warning" | "critical";
};
// By how many numbers there are: always even rows, and one row where the panel has the room.
const COLUMNS: Record<number, string> = {
  3: "grid-cols-3",
  5: "grid-cols-2 @min-[44rem]:grid-cols-5 [&>:last-child]:col-span-2 @min-[44rem]:[&>:last-child]:col-span-1",
  6: "grid-cols-2 @min-[30rem]:grid-cols-3 @min-[52rem]:grid-cols-6",
};
const TONE = { warning: "text-status-pending-fg", critical: "text-destructive" };

/**
 * Every row of numbers: equal columns over the whole panel with a thin line between them. Each cell
 * draws its left and top line, and the outer ones fall outside the panel. `inset` sits in a Panel.
 */
export function Totals({ label, items, inset = false }: { label: string; items: Total[]; inset?: boolean }) {
  return (
    <div data-panel={inset ? undefined : ""} className={cn("@container overflow-hidden", inset && "border-t border-(--edge)")}>
      <dl aria-label={label} className={cn("-mt-px -ml-px grid", COLUMNS[items.length])}>
        {items.map((item) => (
          <div key={item.label} className={cn("min-w-0 border-t border-l border-(--edge) px-6 py-4", items.length === 3 && "@max-[30rem]:pr-2 @max-[30rem]:not-first:pl-4")}>
            <dt className="text-xs text-muted-foreground first-letter:uppercase">{item.label}</dt>
            <dd className={cn("mt-0.5 text-xl leading-7 font-semibold tabular-nums", item.value === 0 ? "text-muted-foreground" : item.alert && TONE[item.alert])}>
              {item.value.toLocaleString("en")}
              {item.days ? <span className="text-xs font-normal text-muted-foreground"> {item.value === 1 ? "day" : "days"}</span> : null}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
