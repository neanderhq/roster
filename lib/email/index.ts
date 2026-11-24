import "server-only";
import { emailTransport, getEnv } from "../env";
import { ConsoleSender } from "./console-sender";
import { FakeSender } from "./fake-sender";
import { ResendSender } from "./resend-sender";
import type { EmailSender } from "./sender";

const globalForEmail = globalThis as typeof globalThis & { rosterEmailSender?: EmailSender };

/** The sender chosen by EMAIL_TRANSPORT, created once per process. */
export function getEmailSender(): EmailSender {
  if (globalForEmail.rosterEmailSender) return globalForEmail.rosterEmailSender;
  const transport = emailTransport();
  let sender: EmailSender;
  if (transport === "resend") {
    const { RESEND_API_KEY, EMAIL_FROM } = getEnv();
    if (!RESEND_API_KEY || !EMAIL_FROM) throw new Error("RESEND_API_KEY and EMAIL_FROM are required for resend");
    sender = new ResendSender(RESEND_API_KEY, EMAIL_FROM);
  } else if (transport === "fake") {
    sender = new FakeSender();
  } else {
    sender = new ConsoleSender();
  }
  return (globalForEmail.rosterEmailSender = sender);
}

/** Tests install their own sender (usually a FakeSender); pass null to clear it. */
export function setEmailSender(sender: EmailSender | null): void {
  if (process.env.NODE_ENV !== "test") throw new Error("setEmailSender() is only allowed when NODE_ENV is 'test'");
  if (sender) globalForEmail.rosterEmailSender = sender;
  else delete globalForEmail.rosterEmailSender;
}
