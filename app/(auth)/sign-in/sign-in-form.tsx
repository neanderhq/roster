"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { AuthForm } from "@/components/auth-form";
import { AuthPage } from "@/components/app/auth-page";
import { AuthMessage, PasswordField } from "@/components/house/auth";
import { PendingLabel } from "@/components/house/motion";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";
import { authMessage, reachAuth } from "@/lib/reach";
import { safeNextPath } from "@/lib/auth/next-path";

export function SignInForm({ next, passwordReset, setupComplete, setupAvailable }: {
  next?: string; passwordReset: boolean; setupComplete: boolean; setupAvailable: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (setupComplete || location.hash === "#sign-in") document.querySelector<HTMLElement>("[data-auth-heading] h1")?.focus();
  }, [setupComplete]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const { error: failure } = await reachAuth(authClient.signIn.email({
      email: String(data.get("email") ?? "").trim().toLowerCase(),
      password: String(data.get("password") ?? ""),
    }));
    if (failure) {
      setPending(false);
      setError(authMessage(failure.status, "Email or password is incorrect"));
      return;
    }
    // A full navigation, so the next request carries the new cookie through the proxy.
    window.location.assign(safeNextPath(next));
  }

  return (
    <AuthPage
      title="Welcome back"
      description="Sign in to your staff directory and leave workspace."
      options={
        setupAvailable ? (
          <Button asChild variant="secondary">
            <Link href="/setup">Set up Neander Employee Directory &amp; Leave</Link>
          </Button>
        ) : undefined
      }
    >
      {setupComplete ? <AuthMessage kind="notice">Your HR administrator account is ready. Sign in with your new password.</AuthMessage> : null}
      {passwordReset ? <AuthMessage kind="notice">Your password was changed. Sign in with the new one.</AuthMessage> : null}
      <AuthForm onSubmit={onSubmit}>
        <div data-auth-field="">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="username" required />
        </div>
        <PasswordField autoComplete="current-password">
          <Link href="/forgot-password" data-auth-link="">
            Forgot password?
          </Link>
        </PasswordField>
        {error ? <AuthMessage>{error}</AuthMessage> : null}
        <Button type="submit" disabled={pending}>
          <PendingLabel busy={pending} label="Sign in" pending="Signing in…" />
        </Button>
      </AuthForm>
    </AuthPage>
  );
}
