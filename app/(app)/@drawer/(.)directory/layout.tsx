import type { ReactNode } from "react";
import { ProfileDrawer } from "../../directory/[personId]/profile-drawer";

/** Stays while people are opened one after another, so only the content changes. */
export default function ProfileDrawerLayout({ children }: { children: ReactNode }) {
  return <ProfileDrawer>{children}</ProfileDrawer>;
}
