import type { ReactNode } from "react";
import { BrandMark } from "@/components/app/brand";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="auth-page">
      <div className="auth-column">
        <p className="auth-brand">
          <BrandMark size={44} />
          <span data-ui="brand-name">Neander Employee Directory &amp; Leave</span>
        </p>
        <div className="auth-card">{children}</div>
        <p className="auth-footer">Your staff directory and leave approvals.</p>
      </div>
    </main>
  );
}
