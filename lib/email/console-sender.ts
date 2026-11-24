import { logger } from "../logger";
import { addressDomain, type EmailSender, type OutgoingEmail } from "./sender";

/** Development transport: logs the kind, the recipient's domain and the subject, never the address or a link. */
export class ConsoleSender implements EmailSender {
  async send(message: OutgoingEmail): Promise<{ providerId: string }> {
    logger.info("email.console", {
      kind: message.kind,
      toDomain: addressDomain(message.to),
      subject: message.subject,
    });
    return { providerId: `console-${crypto.randomUUID()}` };
  }
}
