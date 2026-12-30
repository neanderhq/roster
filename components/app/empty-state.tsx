import type { ReactNode } from "react";
import { Inbox, type LucideIcon } from "lucide-react";

export function EmptyState({ icon: Icon = Inbox, title, description, action }: { icon?: LucideIcon; title: string; description?: string; action?: ReactNode }) {
  return (
    <div data-panel="" className="flex flex-col items-center px-6 py-12 text-center">
      <span aria-hidden="true" className="mb-3 grid size-10 place-items-center rounded-full bg-muted text-muted-foreground">
        <Icon className="size-5" strokeWidth={1.65} />
      </span>
      <p className="text-base leading-6 font-semibold">{title}</p>
      {description ? <p className="mt-1 max-w-prose text-sm text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
