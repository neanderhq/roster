import type { ReactNode } from "react";
import { SettingsArea } from "@/components/app/settings-area";
import { settingsFor } from "@/features/nav";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";

/*
 * Checked here, outside this section's loading boundary, so that a refused viewer gets a
 * real 404 status: once a loading state has streamed, the status is already 200.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const viewer = await authorizePage(policies.viewAdminArea);
  return <SettingsArea sections={settingsFor(viewer.role)}>{children}</SettingsArea>;
}
