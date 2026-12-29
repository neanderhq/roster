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
  return <div className={cn("border-t border-(--edge) px-6 py-5 text-sm max-sm:px-4", className)}>{children}</div>;
}

/** The rows of a panel. A row that opens something carries `rowLink` on its link. */
export const rowClass = "relative transition-colors has-[a]:hover:bg-accent/60";
export const rowLink = "font-medium after:absolute after:inset-0";

/** Facts about a record: a muted label with its value, two columns where there is room. */
export function Facts({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">{children}</dl>;
}

export function Fact({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={cn("min-w-0", wide && "sm:col-span-2")}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm break-words">{children}</dd>
    </div>
  );
}

/** A few totals in one card, above the list they add up. */
export function Totals({ label, items }: { label: string; items: Array<{ label: string; value: ReactNode }> }) {
  return (
    <dl data-panel="" aria-label={label} className="flex flex-wrap gap-x-10 gap-y-4 px-6 py-4 max-sm:gap-x-6 max-sm:px-4">
      {items.map((item) => (
        <div key={item.label}>
          <dt className="text-xs text-muted-foreground first-letter:uppercase">{item.label}</dt>
          <dd className="mt-0.5 text-xl leading-7 font-semibold tabular-nums">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
