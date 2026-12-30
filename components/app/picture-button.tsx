import type { ComponentProps, ReactNode } from "react";
import { Camera, LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A picture that is its own button. With the mouse over it or the keyboard on it, a dark layer with a camera
 * covers it; a touch screen always shows a small camera at its edge. While `busy` the layer stays and a press
 * does nothing. The rounding in `className` is the picture's own.
 */
export function PictureButton({ label, tip, busy = false, className, onClick, children, ...props }: Omit<ComponentProps<"button">, "title" | "aria-label"> & { label: string; tip: string; busy?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      title={tip}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      className={cn("group/picture relative flex-none cursor-pointer outline-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-disabled:cursor-default", className)}
      onClick={(event) => (busy ? event.preventDefault() : onClick?.(event))}
      {...props}
    >
      {/* Hidden text and no aria-label: the name then also counts for initials written in the picture. */}
      <span className="sr-only">{label}</span>
      <span aria-hidden="true" className="contents">{children}</span>
      <span
        aria-hidden="true"
        data-picture-layer=""
        className={cn(
          "absolute inset-0 grid place-items-center rounded-[inherit] bg-black/60 text-white opacity-0 transition-opacity group-hover/picture:opacity-100 group-focus-visible/picture:opacity-100 group-aria-expanded/picture:opacity-100 motion-reduce:transition-none",
          busy && "opacity-100",
        )}
      >
        {busy ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" /> : <Camera className="size-4" />}
      </span>
      <span aria-hidden="true" data-picture-badge="" className="absolute -right-0.5 -bottom-0.5 hidden size-5 place-items-center rounded-full border border-(--edge) bg-background text-foreground [@media(hover:none)]:grid">
        <Camera className="size-3" />
      </span>
    </button>
  );
}
