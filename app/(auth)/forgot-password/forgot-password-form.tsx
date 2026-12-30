"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AuthForm } from "@/components/auth-form";
import { AuthPage } from "@/components/app/auth-page";
import { AuthMessage } from "@/components/house/auth";
import { PendingLabel } from "@/components/house/motion";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";
import { authMessage, reachAuth } from "@/lib/reach";

export function ForgotPasswordForm() {
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    const { error } = await reachAuth(authClient.requestPasswordReset({
      email: String(data.get("email") ?? "").trim().toLowerCase(),
      redirectTo: "/reset-password",
    }));
    setPending(false);
    // The same text for every outcome except a rate limit or no answer, so the page never reveals who has an account.
    setMessage(
      error?.status === 0
        ? authMessage(0, "")
        : error?.status === 429
        ? "Too many requests. Try again later."
        : "If that address belongs to an active account, a reset link is on its way. If nothing arrives, tell your HR team.",
    );
  }

  return (
    <AuthPage
      title="Forgot your password?"
      description="Enter your email address and we will send you a link to choose a new one."
      options={
        <Button asChild variant="secondary">
          <Link href="/sign-in">Back to sign in</Link>
        </Button>
      }
    >
      <AuthForm onSubmit={onSubmit}>
        <div data-auth-field="">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="username" required />
        </div>
        {message ? <AuthMessage kind="notice">{message}</AuthMessage> : null}
        <Button type="submit" disabled={pending}>
          <PendingLabel busy={pending} label="Send reset link" pending="Sending…" />
        </Button>
      </AuthForm>
    </AuthPage>
  );
}
