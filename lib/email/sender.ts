export type OutgoingEmail = {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Short label such as `test`; safe to log. */
  kind: string;
};

export type SendOptions = { idempotencyKey: string };

export interface EmailSender {
  send(message: OutgoingEmail, options: SendOptions): Promise<{ providerId: string }>;
}

export type SendFailureKind = "retryable" | "permanent";

/** Thrown by senders. `retryable` failures are retried with backoff; `permanent` ones go straight to `dead`. */
export class SendError extends Error {
  constructor(
    readonly kind: SendFailureKind,
    message: string,
  ) {
    super(message);
    this.name = "SendError";
  }
}

const URL_PATTERN = /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi;
const ADDRESS_PATTERN = /[^\s<>"',;]+@[^\s<>"',;]+/g;

/** Strips links and addresses from a provider message before it is stored or logged. */
export function sanitizeErrorMessage(message: string): string {
  return message.replace(URL_PATTERN, "[link]").replace(ADDRESS_PATTERN, "[address]").slice(0, 300);
}

/** Domain part of an address, the only piece of a recipient that may appear in logs. */
export function addressDomain(address: string): string {
  const at = address.lastIndexOf("@");
  return at === -1 ? "unknown" : address.slice(at + 1).toLowerCase();
}
