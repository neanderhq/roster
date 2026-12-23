import { UsersRound } from "lucide-react";
import { cn } from "@/lib/utils";

export function BrandMark({ size = 28, className }: { size?: 28 | 44; className?: string }) {
  return <span aria-hidden="true" data-ui="brand-mark" data-auth={size === 44 ? "" : undefined} className={className}>
    <UsersRound />
  </span>;
}

export function Brand({ className }: { className?: string }) {
  return <span className={cn("inline-flex items-center gap-2 tracking-tight", className)}>
    <BrandMark />
    <span data-ui="brand-name">Neander Employee Directory &amp; Leave</span>
  </span>;
}
