import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { main } from "../../../scripts/admin-bootstrap";
import { state, setupAuthDatabase } from "./helpers";

setupAuthDatabase("roster_auth_bootstrap", { seed: false });

const sql = (text: string, values: unknown[] = []) => state.database.client.query(text, values);
let output: string[] = [];
let errors: string[] = [];
const originalArgv = process.argv;

beforeEach(() => {
  output = [];
  errors = [];
  vi.spyOn(console, "log").mockImplementation((line: unknown) => void output.push(String(line)));
  vi.spyOn(console, "error").mockImplementation((line: unknown) => void errors.push(String(line)));
  process.env.MIGRATION_DATABASE_URL = state.database.url;
});
afterEach(() => {
  vi.restoreAllMocks();
  process.argv = originalArgv;
  delete process.env.MIGRATION_DATABASE_URL;
});

const run = (email: string) => {
  process.argv = ["node", "admin-bootstrap.ts", "--email", email, "--name", "First Admin"];
  return main();
};

describe("admin bootstrap", () => {
  it("on an empty company prints one invite link and enqueues no email", async () => {
    expect(await run("First.Admin@roster.test")).toBe(0);
    expect(output).toHaveLength(1);
    expect(output[0]).toMatch(/^http:\/\/localhost:3000\/invite\/[A-Za-z0-9_-]{43}$/);
    expect((await sql("SELECT 1 FROM email_outbox")).rows).toHaveLength(0);
    const user = (await sql(`SELECT role, email, email_verified FROM "user"`)).rows[0];
    expect(user).toEqual({ role: "hr_admin", email: "first.admin@roster.test", email_verified: false });
    expect((await sql(`SELECT action FROM audit_log`)).rows).toEqual([{ action: "staff.invited" }]);
  });

  it("refuses once an HR admin exists", async () => {
    expect(await run("second.admin@roster.test")).toBe(1);
    expect(output).toHaveLength(0);
    expect(errors.join(" ")).toContain("already exists");
    expect((await sql(`SELECT 1 FROM "user"`)).rows).toHaveLength(1);
  });

  it("explains its usage when arguments are missing", async () => {
    process.argv = ["node", "admin-bootstrap.ts"];
    expect(await main()).toBe(2);
  });
});
