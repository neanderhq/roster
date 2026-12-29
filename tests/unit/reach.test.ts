import { describe, expect, it } from "vitest";
import { authMessage, reach, reachAuth } from "../../lib/reach";

describe("a call that gets no answer", () => {
  it("becomes a failure the form can show", async () => {
    expect(await reach(Promise.reject(new TypeError("Failed to fetch")))).toMatchObject({ ok: false, code: "UNKNOWN", message: expect.stringContaining("Check your connection") });
    expect(await reach(Promise.resolve({ ok: true, data: 1 }))).toEqual({ ok: true, data: 1 });
  });

  it("leaves redirects to Next.js", async () => {
    const redirect = Object.assign(new Error("redirect"), { digest: "NEXT_REDIRECT;push;/sign-in;307;" });
    await expect(reach(Promise.reject(redirect))).rejects.toBe(redirect);
  });

  it("is not reported as a wrong password", async () => {
    const { error } = await reachAuth(Promise.reject(new TypeError("Failed to fetch")) as Promise<{ error: { status: number } | null }>);
    expect(authMessage(error!.status, "Email or password is incorrect")).toContain("Check your connection");
  });
});
