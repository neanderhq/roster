"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavSection } from "@/features/nav";

export function Breadcrumbs({ sections }: { sections: NavSection[] }) {
  const path = usePathname();
  const page = sections.flatMap(section => section.items)
    .find(item => path === item.href || path.startsWith(item.href + "/"));
  return (
    <nav aria-label="Breadcrumb">
      <Link href="/">Neander Employee Directory &amp; Leave</Link>
      <span aria-hidden>/</span>
      <span aria-current="page">{page?.label ?? (path === "/admin/departments" ? "Departments" : "Account")}</span>
    </nav>
  );
}
