import { SectionHeader } from "@/components/app/section-header";
import { requireUser } from "@/lib/authz/viewer";
import { ChangePasswordForm } from "./change-password-form";

export const metadata = { title: "Password" };

export default async function PasswordPage() {
  await requireUser();
  return (
    <>
      <SectionHeader title="Password" description="Changing it signs you out on every other device." />
      <ChangePasswordForm />
    </>
  );
}
