import { afterEach, expect, it, vi } from "vitest";
import { ConsoleSender } from "../../lib/email/console-sender";
import { addressDomain, sanitizeErrorMessage } from "../../lib/email/sender";

afterEach(() => vi.restoreAllMocks());

it("logs the kind, the recipient's domain and the subject, and nothing else", async () => {
  const lines: string[] = [];
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    lines.push(String(chunk));
    return true;
  });
  await new ConsoleSender().send({
    kind: "test",
    to: "hana@roster.test",
    subject: "Neander Employee Directory & Leave test email",
    html: '<a href="https://app.example.com/reset?token=abc">Reset</a>',
    text: "https://app.example.com/reset?token=abc",
  });
  const output = lines.join("");
  expect(output).toContain('"toDomain":"roster.test"');
  expect(output).toContain('"kind":"test"');
  expect(output).not.toContain("hana@roster.test");
  expect(output).not.toContain("hana");
  expect(output).not.toContain("http");
});

it("keeps only the domain of an address", () => {
  expect(addressDomain("Someone@Example.COM")).toBe("example.com");
  expect(addressDomain("not-an-address")).toBe("unknown");
});

it("strips links and addresses from provider error text", () => {
  const cleaned = sanitizeErrorMessage("bounce for hana@roster.test see https://resend.com/x?token=1 now");
  expect(cleaned).not.toContain("@");
  expect(cleaned).not.toContain("http");
});
