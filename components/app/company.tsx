"use client";

import { createContext, use, type ReactNode } from "react";

type Company = { name: string; logo: string };
const CompanyContext = createContext<Company | null>(null);

/** Lets the signed-out pages show whose workspace this is, once the company has a logo. */
export function CompanyProvider({ company, children }: { company: Company | null; children: ReactNode }) {
  return <CompanyContext value={company}>{children}</CompanyContext>;
}

export const useCompany = () => use(CompanyContext);
