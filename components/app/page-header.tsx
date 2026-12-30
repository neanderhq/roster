import type { ReactNode } from "react";
import { PageHeading } from "@/components/house/app-shell";

/** One H1 with its status, a one-line description and the page's actions at the right. */
export function PageHeader({ title, status, description, action }: { title: string; status?: ReactNode; description?: string; action?: ReactNode }) {
  return (
    <PageHeading title={title} status={status} description={description}>
      {action}
    </PageHeading>
  );
}
