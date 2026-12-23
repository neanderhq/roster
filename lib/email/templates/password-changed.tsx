import { Text } from "@react-email/components";
import { z } from "zod";
import { EmailLayout } from "./layout";

/** No fields on purpose: the email carries no link and no personal data. */
export const passwordChangedPayloadSchema = z.object({});

export function PasswordChangedEmail() {
  return (
    <EmailLayout preview="Your Neander Employee Directory & Leave password was changed">
      <Text>The password for your Neander Employee Directory &amp; Leave account was just changed.</Text>
      <Text style={{ fontSize: "13px", color: "#6b7280" }}>
        If this was you, there is nothing to do. If it wasn&apos;t, contact HR right away.
      </Text>
    </EmailLayout>
  );
}

PasswordChangedEmail.PreviewProps = {};

export default PasswordChangedEmail;
