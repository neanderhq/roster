import type { ReactNode } from "react";
import { AuthFrame } from "@/components/house/auth";

/** Every signed-out page: the shared frame with this app's one-line footer. */
export function AuthPage(props: { title: string; description: string; options?: ReactNode; children: ReactNode }) {
  return <AuthFrame {...props} footer="Your staff directory and leave approvals." />;
}
