"use client";

import { useActionState } from "react";
import { AuthPage } from "@/components/app/auth-page";
import { AuthMessage, PasswordField } from "@/components/house/auth";
import { PendingLabel } from "@/components/house/motion";
import { Button } from "@/components/ui/button";
import { acceptInviteAction, type AcceptState } from "./actions";

export function AcceptForm({ token, name, email }: { token: string; name: string; email: string }) {
  const [state, action, pending] = useActionState(acceptInviteAction.bind(null, token), { error: null } as AcceptState);
  return (
    <AuthPage title={`Welcome, ${name}`} description="Choose a password to finish setting up your account.">
      <form action={action} data-auth-form="">
        <div data-auth-field="">
          <label htmlFor="email">Email</label>
          <input id="email" value={email} readOnly autoComplete="username" />
        </div>
        <PasswordField label="Password" id="password" name="password" minLength={12} maxLength={128} autoComplete="new-password" required>
          <p data-auth-hint="">12 to 128 characters.</p>
        </PasswordField>
        <PasswordField label="Confirm password" id="confirmation" name="confirmation" maxLength={128} autoComplete="new-password" required />
        {state.error ? (
          <AuthMessage>{state.error}</AuthMessage>
        ) : null}
        <Button type="submit" disabled={pending}>
          <PendingLabel busy={pending} label="Create account" pending="Saving…" />
        </Button>
      </form>
    </AuthPage>
  );
}
