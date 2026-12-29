import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** The browser's own list with the shared field look. Phones open their own picker for it. */
export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      data-slot="select-trigger"
      className={cn(
        "h-9 w-full min-w-0 border border-input bg-card px-3 text-sm outline-none transition-[border-color] disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive",
        className,
      )}
      {...props}
    />
  );
}
