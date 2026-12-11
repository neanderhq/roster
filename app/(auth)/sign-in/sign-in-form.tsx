"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth/client";
import { safeNextPath } from "@/lib/auth/next-path";

export function SignInForm({ next, passwordReset, setupComplete, setupAvailable }: {
  next?: string; passwordReset: boolean; setupComplete: boolean; setupAvailable: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (setupComplete || location.hash === "#sign-in") title.current?.focus();
  }, [setupComplete]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const { error: failure } = await authClient.signIn.email({
      email: String(data.get("email") ?? "").trim().toLowerCase(),
      password: String(data.get("password") ?? ""),
    });
    if (failure) {
      setPending(false);
      setError(failure.status === 429 ? "Too many attempts. Try again in a minute." : "Email or password is incorrect");
      return;
    }
    // A full navigation, so the next request carries the new cookie through the proxy.
    window.location.assign(safeNextPath(next));
  }

  return (
    <>
      <h1 ref={title} id="sign-in" tabIndex={-1} className="text-2xl font-semibold tracking-tight">Sign in to Roster</h1>
      {setupComplete && <p role="status" className="text-sm text-muted-foreground">
        Your HR administrator account is ready. Sign in with your new password.
      </p>}
      {passwordReset ? (
        <p role="status" className="text-sm text-muted-foreground">
          Your password was changed. Sign in with the new one.
        </p>
      ) : null}
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="username" required />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="password">Password</Label>
          <Input id="password" name="password" type="password" autoComplete="current-password" required />
        </div>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <Button type="submit" disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      <Link href="/forgot-password" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        Forgot password?
      </Link>
      {setupAvailable && <Link href="/setup" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        Set up Roster
      </Link>}
    </>
  );
}
