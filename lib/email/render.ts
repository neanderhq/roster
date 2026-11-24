import { render } from "@react-email/components";
import { isEmailKind, registry, type EmailKind } from "./templates/registry";

export type RenderedEmail = { subject: string; html: string; text: string };

/** Validates the payload for `kind`, then renders the HTML and plain-text versions. */
export async function renderEmail(kind: EmailKind, payload: unknown): Promise<RenderedEmail> {
  if (!isEmailKind(kind)) throw new Error(`Unknown email kind: ${String(kind)}`);
  const template = registry[kind];
  const parsed = template.payloadSchema.parse(payload);
  const element = template.component(parsed as never);
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })]);
  return { subject: template.subject(parsed as never), html, text };
}
