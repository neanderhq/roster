import { PageHeader } from "@/components/app/page-header";
import { requireUser } from "@/lib/authz/viewer";
import { ChangePasswordForm } from "./change-password-form";

export const metadata = { title: "Account" };

export default async function AccountPage() {
  const viewer = await requireUser();
  return (
    <div className="flex w-full max-w-sm flex-col gap-6">
      <PageHeader title="Account" description={viewer.email} />
      <ChangePasswordForm />
    </div>
  );
}
