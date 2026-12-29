"use client";

import { useSyncExternalStore, type FormEventHandler, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const subscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

export function AuthForm({ children, className, onSubmit }: {
  children: ReactNode;
  className?: string;
  onSubmit: FormEventHandler<HTMLFormElement>;
}) {
  const hydrated = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);

  // Disabled fields are excluded from native submission until React attaches onSubmit.
  return (
    <form method="post" onSubmit={onSubmit} noValidate data-auth-waiting={hydrated ? undefined : ""}>
      <fieldset disabled={!hydrated} data-auth-form={className ? undefined : ""} className={cn("min-w-0", className)}>
        {children}
      </fieldset>
    </form>
  );
}
