import { describe, expect, it } from "vitest";
import { changedFields } from "../../lib/audit";

describe("changedFields", () => {
  it("keeps only fields whose values differ", () => {
    expect(changedFields({ a: 1, b: 2, c: 3 }, { a: 1, b: 9, c: 3 })).toEqual({
      before: { b: 2 },
      after: { b: 9 },
    });
  });

  it("keeps added and removed keys", () => {
    expect(changedFields({ a: 1 }, { b: 2 })).toEqual({ before: { a: 1 }, after: { b: 2 } });
  });

  it("keeps the whole side for a create or delete", () => {
    expect(changedFields(undefined, { a: 1 })).toEqual({ before: undefined, after: { a: 1 } });
    expect(changedFields({ a: 1 }, undefined)).toEqual({ before: { a: 1 }, after: undefined });
  });
});
