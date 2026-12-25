import { Link } from "@react-email/link";
import { Text } from "@react-email/text";
import { z } from "zod";
import { EmailLayout } from "./layout";

export const testPayloadSchema = z.object({
  /** Link back to the app, built with appLink() by the caller. */
  link: z.string().min(1),
});

export type TestPayload = z.infer<typeof testPayloadSchema>;

export function TestEmail({ link }: TestPayload) {
  return (
    <EmailLayout preview="Neander Employee Directory & Leave test email">
      <Text>This is a test email from Neander Employee Directory &amp; Leave. If you can read it, delivery works.</Text>
      <Link href={link}>Open Neander Employee Directory &amp; Leave</Link>
    </EmailLayout>
  );
}

TestEmail.PreviewProps = { link: "https://roster.example.com" } satisfies TestPayload;

export default TestEmail;
