import "server-only";
import { Resend } from "resend";
import { SendError, sanitizeErrorMessage, type EmailSender, type OutgoingEmail, type SendOptions } from "./sender";

/** 429 and 5xx (and a missing status, which means the request never completed) are worth retrying. */
export function classifyStatus(statusCode: number | null | undefined): "retryable" | "permanent" {
  if (statusCode === null || statusCode === undefined) return "retryable";
  if (statusCode === 429 || statusCode >= 500) return "retryable";
  return "permanent";
}

export class ResendSender implements EmailSender {
  private readonly client: Resend;

  constructor(
    apiKey: string,
    private readonly from: string,
  ) {
    this.client = new Resend(apiKey);
  }

  async send(message: OutgoingEmail, { idempotencyKey }: SendOptions): Promise<{ providerId: string }> {
    let result;
    try {
      result = await this.client.emails.send(
        {
          from: this.from,
          to: message.to,
          subject: message.subject,
          html: message.html,
          text: message.text,
        },
        { idempotencyKey },
      );
    } catch (error) {
      throw new SendError("retryable", sanitizeErrorMessage(error instanceof Error ? error.message : "send failed"));
    }
    if (result.error) {
      const { statusCode, name, message: detail } = result.error;
      const retryable = name === "concurrent_idempotent_requests" || classifyStatus(statusCode) === "retryable";
      throw new SendError(retryable ? "retryable" : "permanent", sanitizeErrorMessage(`${statusCode ?? "network"} ${name}: ${detail}`));
    }
    return { providerId: result.data.id };
  }
}
