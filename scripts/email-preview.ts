import { createServer } from "node:http";
import { renderEmail } from "../lib/email/render";
import { isEmailKind, registry } from "../lib/email/templates/registry";
import { InvitationEmail } from "../lib/email/templates/invitation";
import { previewProps } from "../lib/email/templates/leave-notice";
import { PasswordChangedEmail } from "../lib/email/templates/password-changed";
import { PasswordResetEmail } from "../lib/email/templates/password-reset";
import { TestEmail } from "../lib/email/templates/test-email";

const samples = {
  test: TestEmail.PreviewProps,
  invitation: InvitationEmail.PreviewProps,
  password_reset: PasswordResetEmail.PreviewProps,
  password_changed: PasswordChangedEmail.PreviewProps,
};

const previews = new Map<string, string>();
const links = [];
for (const kind of Object.keys(registry)) {
  if (!isEmailKind(kind)) continue;
  const sample = Object.hasOwn(samples, kind) ? samples[kind as keyof typeof samples] : previewProps;
  const { html, text } = await renderEmail(kind, sample);
  previews.set(`/${kind}`, html);
  previews.set(`/${kind}.txt`, text);
  links.push(`<li><a href="/${kind}">${kind}</a> (<a href="/${kind}.txt">plain text</a>)</li>`);
}
previews.set("/", `<!doctype html><title>Roster email previews</title><ul>${links.join("")}</ul>`);

createServer((request, response) => {
  const path = request.url ?? "/";
  const content = previews.get(path);
  const type = path.endsWith(".txt") ? "text/plain" : "text/html";
  response.writeHead(content ? 200 : 404, { "Content-Type": `${type}; charset=utf-8` });
  response.end(content ?? "Unknown preview");
}).listen(3000, "127.0.0.1", () => console.log("Roster email previews at http://127.0.0.1:3000"));
