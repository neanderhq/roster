import { SendError, type EmailSender, type OutgoingEmail, type SendFailureKind, type SendOptions } from "./sender";

export type SentRecord = { message: OutgoingEmail; idempotencyKey: string; providerId: string };

/** In-memory transport for tests and CI, with scriptable failures. */
export class FakeSender implements EmailSender {
  readonly sent: SentRecord[] = [];
  /** Every call, successful or not, in order. */
  readonly attempts: string[] = [];
  private failures: SendFailureKind[] = [];
  /** Artificial latency per send, so concurrent drains overlap in tests. */
  delayMs = 0;
  /** Text of the scripted failure; tests use it to prove provider errors are scrubbed. */
  failureMessage = "";

  /** Makes the next `count` sends fail. */
  failNext(count: number, kind: SendFailureKind = "retryable"): void {
    for (let i = 0; i < count; i += 1) this.failures.push(kind);
  }

  async send(message: OutgoingEmail, { idempotencyKey }: SendOptions): Promise<{ providerId: string }> {
    this.attempts.push(idempotencyKey);
    if (this.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    const failure = this.failures.shift();
    if (failure) throw new SendError(failure, this.failureMessage || `scripted ${failure} failure`);
    const providerId = `fake-${this.sent.length + 1}`;
    this.sent.push({ message, idempotencyKey, providerId });
    return { providerId };
  }

  sentTo(address: string): SentRecord[] {
    return this.sent.filter((record) => record.message.to === address);
  }

  sentKeys(): string[] {
    return this.sent.map((record) => record.idempotencyKey);
  }

  reset(): void {
    this.sent.length = 0;
    this.attempts.length = 0;
    this.failures = [];
    this.delayMs = 0;
    this.failureMessage = "";
  }
}
