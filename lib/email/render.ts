import { DomUtils, parseDocument } from "htmlparser2";
import { isEmailKind, registry, type EmailKind } from "./templates/registry";

export type RenderedEmail = { subject: string; html: string; text: string };

// Roster templates use Text paragraphs and standalone Button/Link actions.
// Read the visible copy in document order, excluding the hidden preview and layout tables.
function plainText(html: string): string {
  const document = parseDocument(html);
  const blocks = DomUtils.findAll((node) => node.name === "p" || node.name === "a", document.children);
  return blocks.map((block) => {
    const label = DomUtils.textContent(block).trim();
    return block.name === "a" ? `${label} ${block.attribs.href}` : label;
  }).join("\n\n");
}

/** Validates the payload for `kind`, then renders the HTML and plain-text versions. */
export async function renderEmail(kind: EmailKind, payload: unknown): Promise<RenderedEmail> {
  if (!isEmailKind(kind)) throw new Error(`Unknown email kind: ${String(kind)}`);
  const template = registry[kind];
  const parsed = template.payloadSchema.parse(payload);
  const element = template.component(parsed as never);
  const doctype = '<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">';
  // Load the server renderer only when the outbox actually renders a message.
  const { renderToStaticMarkup } = await import("react-dom/server");
  const html = doctype + renderToStaticMarkup(element);
  return { subject: template.subject(parsed as never), html, text: plainText(html) };
}
