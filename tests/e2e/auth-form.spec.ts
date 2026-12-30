import { expect, test } from "@playwright/test";

test.skip(process.env.E2E_AUTH !== "1", "needs the auth container with a seeded database");
test.use({ javaScriptEnabled: false, extraHTTPHeaders: { "x-forwarded-for": "203.0.113.23" } });

const cases = [
  { path: "/sign-in", button: "Sign in", fields: 2 },
  { path: "/forgot-password", button: "Send reset link", fields: 1 },
  { path: "/reset-password?token=fictional-reset-token", button: "Change password", fields: 2 },
  { path: "/settings/password", button: "Change password", fields: 3 },
];

for (const { path, button, fields } of cases) {
  test(`${path.split("?")[0]} keeps form values out of URLs without JavaScript`, async ({ page, baseURL }) => {
    const expectedURL = new URL(path, baseURL);
    if (path === "/settings/password") {
      const signIn = await page.request.post("/api/auth/sign-in/email", {
        headers: { origin: expectedURL.origin },
        data: { email: "ana@roster.test", password: "Roster-Test-Password-1" },
      });
      expect(signIn.ok()).toBe(true);
    }

    await page.goto(path);
    await expect(page).toHaveURL(expectedURL.href);
    // The loading boundary can stream the form into a hidden segment.
    const form = page.locator("form").filter({
      has: path === "/settings/password"
        ? page.locator('input[name="currentPassword"]')
        : page.getByRole("button", { name: button, exact: true }),
    });
    const submit = form.locator('button[type="submit"]');
    const inputs = form.locator("input");
    await expect(inputs).toHaveCount(fields);
    await expect(submit).toBeDisabled();
    for (const input of await inputs.all()) await expect(input).toBeDisabled();

    const requests: string[] = [];
    page.on("request", (request) => requests.push(request.url()));
    const result = await form.evaluate((element: HTMLFormElement) => {
      // Simulate prefilled controls without changing their disabled state.
      for (const [index, input] of Array.from(element.querySelectorAll("input")).entries()) {
        input.value = input.type === "email" ? "fictional@example.invalid" : `Fictional-password-${index}`;
      }
      let submitted = false;
      element.addEventListener("submit", () => { submitted = true; });
      element.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      return { submitted, fields: Array.from(new FormData(element).keys()) };
    });
    expect(result).toEqual({ submitted: false, fields: [] });
    await expect(page).toHaveURL(expectedURL.href);
    expect(requests).toEqual([]);
  });
}
