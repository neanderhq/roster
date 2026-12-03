import "server-only";
import { createHash } from "node:crypto";
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { SendError, type EmailSender, type OutgoingEmail, type SendOptions } from "./sender";

type Client = Pick<SESv2Client, "send">;
export const classifyStatus = (status?: number): "retryable" | "permanent" =>
  status === undefined || status === 429 || status >= 500 ? "retryable" : "permanent";

/** Uses Neander's assigned sender/configuration set and the native credential chain. */
export class SesSender implements EmailSender {
  private readonly client: Client;
  constructor(region: string, private readonly from: string, private readonly configurationSet: string, client?: Client) {
    // The outbox owns retries; disable SDK retries to avoid hidden duplicate submissions.
    this.client = client ?? new SESv2Client({ region, maxAttempts: 1 });
  }
  async send(message: OutgoingEmail, options: SendOptions): Promise<{ providerId: string }> {
    try {
      const result = await this.client.send(new SendEmailCommand({
        FromEmailAddress: this.from,
        Destination: { ToAddresses: [message.to] },
        ConfigurationSetName: this.configurationSet,
        Content: { Simple: {
          Subject: { Data: message.subject, Charset: "UTF-8" },
          Body: { Html: { Data: message.html, Charset: "UTF-8" }, Text: { Data: message.text, Charset: "UTF-8" } },
        } },
        EmailTags: [{ Name: "roster-outbox", Value: createHash("sha256").update(options.idempotencyKey).digest("hex") }],
      }));
      if (!result.MessageId) throw new SendError("retryable", "SES returned no message ID");
      return { providerId: result.MessageId };
    } catch (error) {
      if (error instanceof SendError) throw error;
      const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
      // Never store provider text, recipient addresses or reset/invitation links.
      throw new SendError(classifyStatus(status), `SES send failed (${status ?? "transport"})`);
    }
  }
}
