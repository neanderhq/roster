import { describe, expect, it } from "vitest";
import { getPostgresCode, isSerializationFailure } from "../../lib/db/pg-error";

describe("serialization retry classification", () => {
  it("retries PostgreSQL serialization and deadlock failures", () => {
    expect(isSerializationFailure({ code: "40001" })).toBe(true);
    expect(isSerializationFailure({ code: "40P01" })).toBe(true);
  });

  it("does not retry unrelated PostgreSQL errors", () => {
    expect(isSerializationFailure({ code: "23505" })).toBe(false);
    expect(isSerializationFailure(new Error("oops"))).toBe(false);
    expect(isSerializationFailure("40001")).toBe(false);
  });

  it("returns the PostgreSQL code when present", () => {
    expect(getPostgresCode({ code: "23505" })).toBe("23505");
    expect(getPostgresCode(new Error("oops"))).toBe("");
  });

  it("finds the code on the cause of a wrapped Drizzle error", () => {
    const wrapped = new Error("Failed query", { cause: { code: "40001" } });
    expect(getPostgresCode(wrapped)).toBe("40001");
    expect(isSerializationFailure(wrapped)).toBe(true);
  });
});
