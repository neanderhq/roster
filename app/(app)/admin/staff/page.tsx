import { permanentRedirect } from "next/navigation";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { param, type SearchParams } from "@/lib/url";

/** Staff is part of the directory now. Old addresses keep their search and filters. */
export default async function StaffPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await authorizePage(policies.manageStaff);
  const params = await searchParams;
  const next = new URLSearchParams();
  for (const key of ["q", "status", "role", "sort", "dir", "page", "open"]) {
    const value = param(params, key);
    if (value) next.set(key, value);
  }
  const department = param(params, "department");
  if (department) next.set("dept", department);
  const query = next.toString();
  permanentRedirect(query ? `/directory?${query}` : "/directory");
}
