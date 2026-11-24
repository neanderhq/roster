import { describe, expect, it } from "vitest";
import { DomainError, mapPgError, toFailure } from "../../lib/errors";

describe("mapPgError", () => {
  it.each([
    ["23P01", "OVERLAP"],
    ["23505", "DUPLICATE"],
    ["23503", "IN_USE"],
    ["40001", "RETRY"],
    ["40P01", "RETRY"],
  ])("maps %s to %s", (pgCode, code) => {
    expect(mapPgError({ code: pgCode })?.code).toBe(code);
  });

  it("returns null for unknown errors and passes DomainError through", () => {
    expect(mapPgError(new Error("x"))).toBeNull();
    const domain = new DomainError("STALE", "newer values exist");
    expect(mapPgError(domain)).toBe(domain);
  });

  it("never leaks raw error text in a failure result", () => {
    expect(toFailure(new Error("secret connection details"))).toEqual({
      ok: false,
      code: "UNKNOWN",
      message: "Something went wrong",
    });
  });
});
