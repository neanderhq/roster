import { expect, it, vi } from "vitest";
import { SesSender } from "../../lib/email/ses-sender";
import type { SESv2Client } from "@aws-sdk/client-sesv2";
const message = { kind: "test", to: "hana@roster.test", subject: "Hi", html: "<p>Hi</p>", text: "Hi" };
function sender(send: ReturnType<typeof vi.fn>) {
  return new SesSender("us-east-1", "Roster <assigned@example.test>", "assigned-config", { send } as unknown as SESv2Client);
}
it("uses the assigned SES sender, configuration set, recipient and both bodies", async () => {
  const send = vi.fn().mockResolvedValue({ MessageId: "msg-123" });
  await expect(sender(send).send(message, { idempotencyKey: "stable-key" })).resolves.toEqual({ providerId: "msg-123" });
  expect(send.mock.calls[0][0].input).toMatchObject({ FromEmailAddress: "Roster <assigned@example.test>", ConfigurationSetName: "assigned-config", Destination: { ToAddresses: [message.to] }, Content: { Simple: { Subject: { Data: "Hi" }, Body: { Text: { Data: "Hi" }, Html: { Data: "<p>Hi</p>" } } } } });
});
it.each([429, 500, 503])("leaves SES %i failures retryable", async (status) => {
  const send = vi.fn().mockRejectedValue({ $metadata: { httpStatusCode: status } });
  await expect(sender(send).send(message, { idempotencyKey: "key" })).rejects.toMatchObject({ kind: "retryable" });
});
it("makes a definitive recipient rejection permanent without leaking provider details", async () => {
  const send = vi.fn().mockRejectedValue({ message: "hana@roster.test secret link", $metadata: { httpStatusCode: 400 } });
  await expect(sender(send).send(message, { idempotencyKey: "key" })).rejects.toMatchObject({ kind: "permanent", message: "SES send failed (400)" });
});
it("keeps a missing SES message ID retryable", async () => {
  await expect(sender(vi.fn().mockResolvedValue({})).send(message, { idempotencyKey: "key" })).rejects.toMatchObject({ kind: "retryable" });
});
