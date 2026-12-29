import type { ReactNode } from "react";
import { CompanyProvider } from "@/components/app/company";
import { PageEnter } from "@/components/house/motion";
import { loadCompany } from "@/features/settings/queries";
import { getEnv } from "@/lib/env";

export default async function AuthLayout({ children }: { children: ReactNode }) {
  // Signing in must work, or say why it does not, even when this cannot be read.
  const company = getEnv().DATABASE_URL ? await loadCompany().catch(() => null) : null;
  return (
    <CompanyProvider company={company?.logo ? { name: company.name, logo: company.logo } : null}>
      <PageEnter page="account">{children}</PageEnter>
    </CompanyProvider>
  );
}
