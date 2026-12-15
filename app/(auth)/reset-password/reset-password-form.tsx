"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthForm } from "@/components/auth-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth/client";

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
    const { error: failure } = await authClient.resetPassword({ newPassword, token });
    if (failure) {
      setPending(false);
      setError(INVALID);
      return;
    }
    router.push("/sign-in?reset=1");
  }

  return (
    <>
      <h1 className="auth-title">Choose a new password</h1>
      <AuthForm onSubmit={onSubmit} className="auth-form">
        <div className="auth-field">
          <Label htmlFor="password">New password</Label>
          <Input id="password" name="password" type="password" autoComplete="new-password" required className="auth-input" />
          <p className="text-xs text-muted-foreground">12 to 128 characters.</p>
        </div>
        <div className="auth-field">
          <Label htmlFor="confirmation">Confirm password</Label>
          <Input id="confirmation" name="confirmation" type="password" autoComplete="new-password" required className="auth-input" />
        </div>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <Button type="submit" disabled={pending || !token} className="auth-submit">
          {pending ? "Saving…" : "Change password"}
        </Button>
      </AuthForm>
      <div className="auth-alt">
        <Button asChild variant="secondary"><Link href="/forgot-password">Request a new link</Link></Button>
      </div>
    </>
  );
}
