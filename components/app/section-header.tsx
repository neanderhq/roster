import type { ReactNode } from "react";

/** The name of one section inside Settings, one step below the page's own title. */
export function SectionHeader({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h2 className="text-lg leading-7 font-semibold tracking-[-.01em]">{title}</h2>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {action ? <div data-heading-actions="">{action}</div> : null}
    </div>
  );
}
