import type { ComponentProps, ReactNode } from "react";
import { NativeSelect } from "@/components/ui/native-select";

/** Search and filters on one line above a list. Each control names itself, so none needs a label above it. */
export const filterRow = "flex flex-wrap items-center gap-2 pb-4";

export function FilterSelect(props: ComponentProps<"select"> & { "aria-label": string }) {
  return <NativeSelect {...props} className="flex-1 basis-40 sm:w-auto sm:max-w-56 sm:flex-none sm:basis-auto" />;
}

/** A date with its name inside the field. */
export function FilterDate({ label, ...props }: Omit<ComponentProps<"input">, "type"> & { label: string }) {
  return (
    <label className="flex h-9 flex-1 basis-40 items-center gap-2 rounded-lg border border-input bg-card pl-3 text-sm transition-[border-color] focus-within:border-(--field-focus) max-md:h-11 sm:flex-none sm:basis-auto">
      <span className="text-muted-foreground">{label}</span>
      <input type="date" className="h-full min-h-0! min-w-0 flex-1 bg-transparent pr-3 outline-none" {...props} />
    </label>
  );
}

export function FilterCheck({ children, ...props }: Omit<ComponentProps<"input">, "type"> & { children: ReactNode }) {
  return (
    <label className="flex h-9 items-center gap-2 text-sm max-md:h-11">
      <input type="checkbox" className="size-4" {...props} />
      <span className="first-letter:uppercase">{children}</span>
    </label>
  );
}
