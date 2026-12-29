import { UsersRound } from "lucide-react";
import { cn } from "@/lib/utils";

export const PRODUCT_NAME = "Neander Employee Directory & Leave";

/** The product's icon. The shell and the sign-in page draw the circle around it. */
export function BrandIcon() {
  return <UsersRound aria-hidden="true" />;
}

/** The same mark and name on every signed-out page. */
export function AuthBrand({ className }: { className?: string }) {
  return (
    <div data-ui="auth-brand" className={cn("inline-flex items-center gap-3", className)}>
      <span data-ui="brand-mark" aria-hidden="true" className="rounded-full bg-(--product-mark) text-white">
        <BrandIcon />
      </span>
      <span data-ui="brand-name">{PRODUCT_NAME}</span>
    </div>
  );
}
