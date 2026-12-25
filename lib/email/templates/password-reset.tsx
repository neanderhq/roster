import { Button } from "@react-email/button";
import { Text } from "@react-email/text";
import { z } from "zod";
import { EmailLayout } from "./layout";

export const passwordResetPayloadSchema = z.object({
  /** The Better Auth reset link, built on APP_URL. */
  link: z.string().min(1),
});

export type PasswordResetPayload = z.infer<typeof passwordResetPayloadSchema>;

export function PasswordResetEmail({ link }: PasswordResetPayload) {
  return (
    <EmailLayout preview="Reset your Neander Employee Directory & Leave password">
      <Text>We received a request to reset the password for your Neander Employee Directory &amp; Leave account.</Text>
      <Button
        href={link}
        style={{ backgroundColor: "#111827", color: "#ffffff", padding: "10px 16px", borderRadius: "6px", textDecoration: "none" }}
      >
        Choose a new password
      </Button>
      <Text style={{ fontSize: "13px", color: "#6b7280" }}>
        This link expires in 1 hour. If this wasn&apos;t you, you can ignore this email and your password stays as it is.
      </Text>
    </EmailLayout>
  );
}

PasswordResetEmail.PreviewProps = {
  link: "https://roster.example.com/api/auth/reset-password/example-token?callbackURL=%2Freset-password",
} satisfies PasswordResetPayload;

export default PasswordResetEmail;
