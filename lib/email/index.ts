import "server-only";
import { emailTransport, getEnv } from "../env";
import { ConsoleSender } from "./console-sender";
import { FakeSender } from "./fake-sender";
import { SesSender } from "./ses-sender";
import type { EmailSender } from "./sender";

const globalForEmail = globalThis as typeof globalThis & { rosterEmailSender?: EmailSender };

/** The sender chosen by EMAIL_TRANSPORT, created once per process. */
export function getEmailSender(): EmailSender {
  if (globalForEmail.rosterEmailSender) return globalForEmail.rosterEmailSender;
  const transport = emailTransport();
  let sender: EmailSender;
  if (transport === "ses") {
    const { AWS_REGION, AWS_SES_CONFIGURATION_SET, NEANDER_EMAIL_FROM } = getEnv();
    if (!AWS_REGION || !AWS_SES_CONFIGURATION_SET || !NEANDER_EMAIL_FROM) throw new Error("Managed email bindings are not configured");
    sender = new SesSender(AWS_REGION, NEANDER_EMAIL_FROM, AWS_SES_CONFIGURATION_SET);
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
