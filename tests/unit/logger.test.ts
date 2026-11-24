import { describe, expect, it } from "vitest";
import { formatLog, redact } from "../../lib/logger";

describe("logger", () => {
  it("writes a JSON line with level, msg, requestId and time", () => {
    const line = JSON.parse(formatLog("info", "hello", { requestId: "r-1" }));
    expect(line).toMatchObject({ level: "info", msg: "hello", requestId: "r-1" });
    expect(typeof line.time).toBe("string");
  });

  it("redacts sensitive keys", () => {
    const fields = redact({
      password: "p",
      resetToken: "t",
      note: "private",
      email: "a@b.test",
      callbackUrl: "https://x.test",
      safe: "kept",
    });
    expect(fields).toEqual({
      password: "[redacted]",
      resetToken: "[redacted]",
      note: "[redacted]",
      email: "[redacted]",
      callbackUrl: "[redacted]",
      safe: "kept",
    });
  });

  it("redacts values containing token= and nested sensitive keys", () => {
    const fields = redact({ detail: "see /reset?token=abc", nested: { email: "a@b.test", ok: 1 } });
    expect(fields).toEqual({ detail: "[redacted]", nested: { email: "[redacted]", ok: 1 } });
    expect(formatLog("error", "x", { detail: "token=abc" })).not.toContain("abc");
  });
});
