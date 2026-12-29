import type { ReactNode } from "react";
import { PageEnter } from "@/components/house/motion";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return <PageEnter page="account">{children}</PageEnter>;
}
