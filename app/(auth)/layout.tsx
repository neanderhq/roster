import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="auth-page">
      <div className="auth-column">
        <p className="auth-brand">Roster</p>
        <div className="auth-card">{children}</div>
        <p className="auth-footer">Your staff directory and leave approvals.</p>
      </div>
    </main>
  );
}
