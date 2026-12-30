import Link from "next/link";
import { connection } from "next/server";
import { AuthPage } from "@/components/app/auth-page";
import { Button } from "@/components/ui/button";
import { emailIsOff } from "@/lib/email/state";
import { ForgotPasswordForm } from "./forgot-password-form";

export const metadata = { title: "Forgot password" };

export default async function ForgotPasswordPage() {
  // Asked when the page is opened: the setting belongs to the running app, not to the build.
  await connection();
  if (emailIsOff()) {
    return (
      <AuthPage title="Forgot your password?" description="Email is not set up in this app, so it cannot send you a link to choose a new one. Ask your HR team: they can give you one.">
        <Button asChild>
          <Link href="/sign-in">Back to sign in</Link>
        </Button>
      </AuthPage>
    );
  }
  return <ForgotPasswordForm />;
}
