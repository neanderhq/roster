import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PRODUCT_NAME } from "@/components/app/brand";
import project from "@/project.json";

const pages = globSync("app/**/{page,not-found}.tsx").map((file) => ({ file, code: readFileSync(file, "utf8") }));

describe("browser tab titles", () => {
  it("finds the pages", () => expect(pages.length).toBeGreaterThan(20));

  it.each(pages)("$file names itself, without the app's name", ({ code }) => {
    // An old address that only sends people on is never shown.
    if (/\b(permanentRedirect|redirect)\(/.test(code) && !/return\s*[(<]/.test(code)) return;
    expect(code).toMatch(/export const metadata = \{ title: "[^"]+"|generateMetadata/);
    expect(code.match(/metadata = \{ title: "([^"]+)"/)?.[1] ?? "").not.toContain("Neander");
  });

  it("adds the name of the app once, in the root layout", () => {
    expect(readFileSync("app/layout.tsx", "utf8")).toContain("template: `%s · ${project.name}`");
    expect(PRODUCT_NAME).toBe(project.name);
  });
});
