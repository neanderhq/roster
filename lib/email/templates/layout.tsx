import { Body } from "@react-email/body";
import { Container } from "@react-email/container";
import { Head } from "@react-email/head";
import { Html } from "@react-email/html";
import { Preview } from "@react-email/preview";
import { Section } from "@react-email/section";
import { Text } from "@react-email/text";
import type { ReactNode } from "react";

const body = { backgroundColor: "#f6f6f4", fontFamily: "Inter, Helvetica, Arial, sans-serif", margin: 0, padding: "24px 0" };
const card = { backgroundColor: "#ffffff", border: "1px solid #e5e5e0", borderRadius: "8px", padding: "24px", maxWidth: "520px" };
const brand = { fontSize: "14px", fontWeight: 600, color: "#1f2937", margin: "0 0 16px" };
const footer = { fontSize: "12px", color: "#6b7280", margin: "24px 0 0" };

/** Shared frame: company name on top, a plain footer, and no tracking pixels or remote images. */
export function EmailLayout({
  preview,
  companyName = "Neander Employee Directory & Leave",
  children,
}: {
  preview: string;
  companyName?: string;
  children: ReactNode;
}) {
  return (
    <Html lang="en">
      <Head />
      <Preview>{preview}</Preview>
      <Body style={body}>
        <Container style={card}>
          <Text style={brand}>{companyName}</Text>
          <Section>{children}</Section>
          <Text style={footer}>This is an automated message from {companyName}. Please do not reply.</Text>
        </Container>
      </Body>
    </Html>
  );
}
