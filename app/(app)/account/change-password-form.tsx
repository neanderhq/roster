"use client";

import { useState, type FormEvent } from "react";
import { AuthForm } from "@/components/auth-form";
import { Button } from "@/components/ui/button";
import { SecretInput } from "@/components/house/secret-input";
import { PendingLabel } from "@/components/house/motion";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth/client";
import { authMessage, reachAuth } from "@/lib/reach";
import { passwordChangedAction } from "./actions";

export function ChangePasswordForm() {
  const [message, setMessage] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const newPassword = String(data.get("newPassword") ?? "");
    if (newPassword.length < 12 || newPassword.length > 128) {
      setMessage({ kind: "error", text: "Use 12 to 128 characters" });
      return;
    }
    if (newPassword !== String(data.get("confirmation") ?? "")) {
      setMessage({ kind: "error", text: "The passwords do not match" });
      return;
    }
    setPending(true);
    const { error } = await reachAuth(authClient.changePassword({
      currentPassword: String(data.get("currentPassword") ?? ""),
      newPassword,
      revokeOtherSessions: true,
    }));
    if (error) {
      setPending(false);
      setMessage({ kind: "error", text: authMessage(error.status, "Your current password is incorrect") });
      return;
    }
    // The password is already changed; a lost connection here must not leave the form waiting.
    await passwordChangedAction().catch(() => undefined);
    setPending(false);
    form.reset();
    setMessage({ kind: "ok", text: "Password changed. You were signed out everywhere else." });
  }

  return (
    <AuthForm onSubmit={onSubmit} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Label htmlFor="currentPassword">Current password</Label>
        <SecretInput id="currentPassword" name="currentPassword" what="current password" autoComplete="current-password" required />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="newPassword">New password</Label>
        <SecretInput id="newPassword" name="newPassword" what="new password" autoComplete="new-password" required />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="confirmation">Confirm new password</Label>
        <SecretInput id="confirmation" name="confirmation" what="confirmation" autoComplete="new-password" required />
      </div>
      {message ? (
        <p role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? "text-sm text-destructive" : "text-sm"}>
          {message.text}
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          <PendingLabel busy={pending} label="Change password" pending="Saving…" />
        </Button>
      </div>
    </AuthForm>
  );
}
