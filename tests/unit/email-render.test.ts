import { afterEach, expect, it } from "vitest";
import { resetEnvCache } from "../../lib/env";
import { appLink } from "../../lib/email/links";
import { renderEmail } from "../../lib/email/render";

afterEach(() => {
  delete process.env.APP_URL;
  resetEnvCache();
});

it("builds links from APP_URL only", () => {
  process.env.APP_URL = "https://roster.example.com";
  expect(appLink("/reset", { token: "t" })).toBe("https://roster.example.com/reset?token=t");
  expect(appLink("x")).toBe("https://roster.example.com/x");
});

it("refuses to build a link without APP_URL", () => {
  expect(() => appLink("/")).toThrow(/APP_URL/);
});

it("renders html and plain text for the test kind, with no tracking pixel", async () => {
  const { subject, html, text } = await renderEmail("test", { link: "https://roster.example.com/" });
  expect(subject).toBe("Neander Employee Directory & Leave test email");
  expect(html).toContain('href="https://roster.example.com/"');
  expect(text).toContain("https://roster.example.com/");
  expect(html).not.toMatch(/<img/i);
});

it("rejects a payload that fails the kind's schema", async () => {
  await expect(renderEmail("test", {})).rejects.toThrow();
});

it("keeps invitation copy and the exact action URL without duplicating the hidden preview", async () => {
  const link = "https://roster.example.com/invite/token?next=%2Fteam&lang=en";
  const { html, text } = await renderEmail("invitation", { inviter: "A & B <HR>", link });
  expect(html).toContain("A &amp; B &lt;HR&gt;");
  expect(html).toContain('href="https://roster.example.com/invite/token?next=%2Fteam&amp;lang=en"');
  expect(text.split("\n\n")).toEqual([
    "Neander Employee Directory & Leave",
    "A & B <HR> invited you to Neander Employee Directory & Leave.",
    `Set up your account ${link}`,
    "This invitation expires in 7 days.",
    "This is an automated message from Neander Employee Directory & Leave. Please do not reply.",
  ]);
});
