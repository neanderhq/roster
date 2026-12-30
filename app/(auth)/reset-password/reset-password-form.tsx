"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthForm } from "@/components/auth-form";
import { AuthPage } from "@/components/app/auth-page";
import { AuthMessage, PasswordField } from "@/components/house/auth";
import { PendingLabel } from "@/components/house/motion";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";
import { authMessage, reachAuth } from "@/lib/reach";

const INVALID = "This reset link is no longer valid. Request a new one.";

export function ResetPasswordForm({ token }: { token: string | null }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(token ? null : INVALID);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    const data = new FormData(event.currentTarget);
    const newPassword = String(data.get("password") ?? "");
    if (newPassword.length < 12 || newPassword.length > 128) {
      setError("Use 12 to 128 characters");
      return;
    }
    if (newPassword !== String(data.get("confirmation") ?? "")) {
      setError("The passwords do not match");
      return;
    }
    setPending(true);
    const { error: failure } = await reachAuth(authClient.resetPassword({ newPassword, token }));
    if (failure) {
      setPending(false);
      setError(authMessage(failure.status, INVALID));
      return;
    }
    router.push("/sign-in?reset=1");
  }

  return (
    <AuthPage
      title="Choose a new password"
      description="Use it the next time you sign in."
      options={
        <Button asChild variant="secondary">
          <Link href="/forgot-password">Request a new link</Link>
        </Button>
      }
    >
      <AuthForm onSubmit={onSubmit}>
        <PasswordField label="New password" autoComplete="new-password">
          <p data-auth-hint="">12 to 128 characters.</p>
        </PasswordField>
        <PasswordField label="Confirm password" id="confirmation" autoComplete="new-password" />
        {error ? <AuthMessage>{error}</AuthMessage> : null}
        <Button type="submit" disabled={pending || !token}>
          <PendingLabel busy={pending} label="Change password" pending="Saving…" />
        </Button>
      </AuthForm>
    </AuthPage>
  );
}
