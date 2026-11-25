"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { acceptInviteAction, type AcceptState } from "./actions";

export function AcceptForm({ token, name, email }: { token: string; name: string; email: string }) {
  const [state, action, pending] = useActionState(acceptInviteAction.bind(null, token), { error: null } as AcceptState);
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Welcome, {name}</h1>
      <p className="text-sm text-muted-foreground">Choose a password to finish setting up your account.</p>
      <form action={action} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" value={email} readOnly autoComplete="username" />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="password">Password</Label>
          <Input id="password" name="password" type="password" minLength={12} maxLength={128} autoComplete="new-password" required />
          <p className="text-xs text-muted-foreground">12 to 128 characters.</p>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="confirmation">Confirm password</Label>
          <Input id="confirmation" name="confirmation" type="password" maxLength={128} autoComplete="new-password" required />
        </div>
        {state.error ? (
          <p role="alert" className="text-sm text-destructive">
            {state.error}
          </p>
        ) : null}
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Create account"}
        </Button>
      </form>
    </>
  );
}
