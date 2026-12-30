import type { ReactNode } from "react";
import { PRODUCT_NAME } from "@/components/app/brand";
import { EmailStateProvider } from "@/components/app/email-state";
import { PicturesProvider } from "@/components/app/person-avatar";
import { Shell } from "@/components/app/shell";
import { approvalCount } from "@/features/approvals/queries";
import { navFor, ROLE_LABELS, settingsFor } from "@/features/nav";
import { loadPictures } from "@/features/pictures/service";
import { loadCompany } from "@/features/settings/queries";
import { requireUser } from "@/lib/authz/viewer";
import { emailIsOff } from "@/lib/email/state";
import { getEnv } from "@/lib/env";

export default async function AppLayout({ children, drawer }: { children: ReactNode; drawer: ReactNode }) {
  const viewer = await requireUser();
  const [waiting, company, pictures] = await Promise.all([approvalCount(viewer), loadCompany(), loadPictures(viewer)]);
  return (
    <EmailStateProvider off={emailIsOff()}>
    <PicturesProvider pictures={pictures}>
    <Shell
      company={company}
      sections={navFor(viewer.role)}
      settings={settingsFor(viewer.role)}
      waiting={waiting}
      account={{ id: viewer.userId, name: viewer.name, email: viewer.email, role: ROLE_LABELS[viewer.role] }}
      notice={
        getEnv().MAINTENANCE_MODE === "1" ? (
          <p role="status" className="mb-4 rounded-lg bg-status-pending-bg px-4 py-3 text-sm text-status-pending-fg">
            {PRODUCT_NAME} is read-only for maintenance. You can look things up, but changes are paused.
          </p>
        ) : null
      }
      drawer={drawer}
    >
      {children}
    </Shell>
    </PicturesProvider>
    </EmailStateProvider>
  );
}
