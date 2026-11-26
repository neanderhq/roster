import { describe, expect, it } from "vitest";

import { parseImportFile } from "../../features/imports/parse";
import { uploadImportSchema } from "../../features/imports/schema";

const file = (overrides: Partial<Parameters<typeof parseImportFile>[0]>) => ({
  name: "people.csv",
  type: "text/csv",
  size: 128,
  text: "email,full_name\nana@roster.test,Ana Silva\n",
  ...overrides,
});

describe("parseImportFile", () => {
  it("strips a BOM and normalizes headers", () => {
    const result = parseImportFile(file({ text: "﻿ Email , Full Name \r\nANA@ROSTER.TEST,Ana Silva\r\n" }));
    expect(result).toEqual({
      ok: true,
      rows: [{ rowNumber: 1, values: { email: "ANA@ROSTER.TEST", full_name: "Ana Silva" } }],
    });
  });

  it("uses the delimiter that produces more header columns", () => {
    const result = parseImportFile(file({ text: "email;full_name;job_title\nana@roster.test;Ana Silva;Engineer\n" }));
    expect(result.ok && result.rows[0]?.values.job_title).toBe("Engineer");
  });

  it("rejects an oversized file", () => {
    expect(parseImportFile(file({ size: 1024 * 1024 + 1 }))).toEqual({
      ok: false,
      errors: [{ field: "file", message: "The file must be 1 MB or smaller" }],
    });
  });

  it("rejects the wrong extension", () => {
    expect(parseImportFile(file({ name: "people.txt" }))).toEqual({
      ok: false,
      errors: [{ field: "file", message: "Choose a .csv file" }],
    });
  });

  it("rejects a non-CSV MIME type", () => {
    expect(parseImportFile(file({ type: "text/plain" }))).toEqual({
      ok: false,
      errors: [{ field: "file", message: "Choose a .csv file" }],
    });
  });

  it("rejects a missing email header before checking rows", () => {
    expect(parseImportFile(file({ text: "full_name\nAna Silva\n" }))).toEqual({
      ok: false,
      errors: [{ field: "headers", message: "Missing column: email" }],
    });
  });

  it("rejects an unknown header", () => {
    expect(parseImportFile(file({ text: "email,full_name,department_name\nana@roster.test,Ana,Engineering\n" }))).toEqual({
      ok: false,
      errors: [{ field: "headers", message: "Unknown column: department_name" }],
    });
  });
});

describe("upload size limit", () => {
  const limit = 1024 * 1024;

  it("counts bytes, not characters", () => {
    const content = "é".repeat(limit / 2 + 1); // fewer than 1M characters, more than 1 MB
    expect(content.length).toBeLessThan(limit);
    expect(uploadImportSchema.safeParse({ filename: "people.csv", content }).success).toBe(false);
  });

  it("accepts a file of exactly 1 MB", () => {
    const content = "a".repeat(limit);
    expect(uploadImportSchema.safeParse({ filename: "people.csv", content }).success).toBe(true);
  });
});
