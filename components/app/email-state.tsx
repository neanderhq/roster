"use client";

import { createContext, use, type ReactNode } from "react";

const EmailOff = createContext(false);

/** Whether this app can send email at all, so no text promises one that never comes. */
export function EmailStateProvider({ off, children }: { off: boolean; children: ReactNode }) {
  return <EmailOff value={off}>{children}</EmailOff>;
}

export const useEmailOff = () => use(EmailOff);
