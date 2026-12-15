"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AuthForm } from "@/components/auth-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth/client";

export function ForgotPasswordForm() {
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    const { error } = await authClient.requestPasswordReset({
      email: String(data.get("email") ?? "").trim().toLowerCase(),
      redirectTo: "/reset-password",
    });
    setPending(false);
    // The same text for every outcome except a rate limit, so the page never reveals who has an account.
    setMessage(
      error?.status === 429
        ? "Too many requests. Try again later."
        : "If that address belongs to an active account, we've sent a reset link.",
    );
  }

  return (
    <>
      <h1 className="auth-title">Forgot your password?</h1>
      <AuthForm onSubmit={onSubmit} className="auth-form">
        <div className="auth-field">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="username" required className="auth-input" />
        </div>
        {message ? <p role="status" className="text-sm">{message}</p> : null}
        <Button type="submit" disabled={pending} className="auth-submit">
          {pending ? "Sending…" : "Send reset link"}
        </Button>
      </AuthForm>
      <div className="auth-alt">
        <Button asChild variant="secondary"><Link href="/sign-in">Back to sign in</Link></Button>
      </div>
    </>
  );
}
