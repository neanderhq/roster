import { cn } from "@/lib/utils";

/** Roster's logo mark: the only place the product colour appears. Decorative; the name is next to it. */
export function BrandMark({ size = 28, className }: { size?: 28 | 44; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center bg-brand font-semibold text-brand-foreground",
        size === 44 ? "size-11 rounded-xl text-2xl" : "size-7 rounded-md text-base",
        className,
      )}
    >
      R
    </span>
  );
}

/** App header and sidebar brand: 28 px mark, name at 15 px weight 600, 8 px gap. */
export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-[15px] leading-none font-semibold tracking-tight", className)}>
      <BrandMark />
      Roster
    </span>
  );
}
