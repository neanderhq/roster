"use client";

import { useState, type FormEvent } from "react";
import { AuthForm } from "@/components/auth-form";
import { Button } from "@/components/ui/button";
import { SettingRow, SettingRows } from "@/components/house/setting-row";
import { SecretInput } from "@/components/house/secret-input";
import { PendingLabel } from "@/components/house/motion";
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
    <AuthForm onSubmit={onSubmit} className="min-w-0">
      <SettingRows
        foot={
          <>
            {message ? <p role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? "text-destructive" : undefined}>{message.text}</p> : null}
            <Button type="submit" disabled={pending}>
              <PendingLabel busy={pending} label="Change password" pending="Saving…" />
            </Button>
          </>
        }
      >
        <SettingRow id="currentPassword" label="Current password" control="field">
          <SecretInput id="currentPassword" name="currentPassword" what="current password" autoComplete="current-password" required />
        </SettingRow>
        <SettingRow id="newPassword" label="New password" help="Use 12 to 128 characters." control="field">
          <SecretInput id="newPassword" name="newPassword" what="new password" autoComplete="new-password" aria-describedby="newPassword-help" required />
        </SettingRow>
        <SettingRow id="confirmation" label="Confirm new password" control="field">
          <SecretInput id="confirmation" name="confirmation" what="confirmation" autoComplete="new-password" required />
        </SettingRow>
      </SettingRows>
    </AuthForm>
  );
}
