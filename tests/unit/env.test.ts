import { afterEach, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import {
  DatabaseNotConfigured,
  EnvironmentNotConfigured,
  emailTransport,
  getEnv,
  requireAppUrl,
  requireJobsSecret,
  migrationDatabaseUrl,
  optionalMigrationUrl,
  redact,
  requireDatabaseUrl,
  resetEnvCache,
} from "../../lib/env";

const validDatabase = "postgresql://user:secret@localhost:5432/roster";
const validMigration = "postgresql://owner:secret@localhost:5432/roster";

afterEach(() => {
  delete process.env.DATABASE_URL;
  delete process.env.MIGRATION_DATABASE_URL;
  delete process.env.MAINTENANCE_MODE;
  for (const name of ["APP_URL", "EMAIL_TRANSPORT", "RESEND_API_KEY", "EMAIL_FROM", "JOBS_SECRET"]) {
    delete process.env[name];
  }
  resetEnvCache();
  vi.unstubAllEnvs();
});

describe("environment", () => {
  it("throws for a present but invalid DATABASE_URL", () => {
    process.env.DATABASE_URL = "mysql://localhost";
    expect(() => getEnv()).toThrow(/Invalid environment: DATABASE_URL/);
  });

  it("does not throw when DATABASE_URL is missing or empty", () => {
    expect(() => getEnv()).not.toThrow();
    process.env.DATABASE_URL = "";
    resetEnvCache();
    expect(() => getEnv()).not.toThrow();
  });

  it("throws DatabaseNotConfigured only when a URL is required", () => {
    expect(() => requireDatabaseUrl()).toThrow(DatabaseNotConfigured);
    expect(optionalMigrationUrl()).toBeUndefined();
    expect(() => migrationDatabaseUrl()).toThrow(DatabaseNotConfigured);
  });

  it("accepts only 1 for MAINTENANCE_MODE", () => {
    process.env.MAINTENANCE_MODE = "yes";
    expect(() => getEnv()).toThrow(/MAINTENANCE_MODE/);
    process.env.MAINTENANCE_MODE = "1";
    resetEnvCache();
    expect(getEnv().MAINTENANCE_MODE).toBe("1");
  });

  it("prefers the migration URL and falls back to DATABASE_URL", () => {
    process.env.DATABASE_URL = validDatabase;
    expect(requireDatabaseUrl()).toBe(validDatabase);
    expect(migrationDatabaseUrl()).toBe(validDatabase);
    process.env.MIGRATION_DATABASE_URL = validMigration;
    resetEnvCache();
    expect(migrationDatabaseUrl()).toBe(validMigration);
  });

  it("keeps malformed migration settings out of normal web validation", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", validDatabase);
    vi.stubEnv("MIGRATION_DATABASE_URL", "mysql://owner:private-value@localhost/roster");
    vi.stubEnv("APP_URL", "https://roster.example.com");
    vi.stubEnv("BETTER_AUTH_SECRET", "web-secret-".repeat(4));
    expect(getEnv().APP_URL).toBe("https://roster.example.com");
    expect(requireDatabaseUrl()).toBe(validDatabase);
    expect(() => optionalMigrationUrl()).toThrow(/Invalid environment: MIGRATION_DATABASE_URL/);
    expect(() => migrationDatabaseUrl()).toThrow(/Invalid environment: MIGRATION_DATABASE_URL/);
    expect(() => migrationDatabaseUrl()).not.toThrow(/private-value/);
  });

  it.each([undefined, ""])("falls back when the migration URL is %s", (value) => {
    vi.stubEnv("MIGRATION_DATABASE_URL", value);
    vi.stubEnv("DATABASE_URL", validDatabase);
    expect(optionalMigrationUrl()).toBe(validDatabase);
    expect(migrationDatabaseUrl()).toBe(validDatabase);
  });

  it.each([undefined, ""])("requires a database only at point of use when both URLs are %s", (value) => {
    vi.stubEnv("MIGRATION_DATABASE_URL", value);
    vi.stubEnv("DATABASE_URL", value);
    expect(() => getEnv()).not.toThrow();
    expect(optionalMigrationUrl()).toBeUndefined();
    expect(() => migrationDatabaseUrl()).toThrow(DatabaseNotConfigured);
    expect(() => requireDatabaseUrl()).toThrow(DatabaseNotConfigured);
  });

  it("does not let an owner URL bypass invalid application settings", () => {
    vi.stubEnv("MIGRATION_DATABASE_URL", validMigration);
    vi.stubEnv("DATABASE_URL", "mysql://localhost");
    expect(() => requireDatabaseUrl()).toThrow(/Invalid environment: DATABASE_URL/);
    expect(() => optionalMigrationUrl()).toThrow(/Invalid environment: DATABASE_URL/);
  });

  it("preserves literal URL passwords and signing secrets", () => {
    const password = "$(not-executed) equals= quote'\" # dollar$";
    const url = `postgresql://owner:${encodeURIComponent(password)}@localhost/roster`;
    vi.stubEnv("DATABASE_URL", url);
    vi.stubEnv("MIGRATION_DATABASE_URL", url);
    vi.stubEnv("BETTER_AUTH_SECRET", password);
    expect(requireDatabaseUrl()).toBe(url);
    expect(migrationDatabaseUrl()).toBe(url);
    expect(getEnv().BETTER_AUTH_SECRET).toBe(password);
  });

  it.each(["mysql://owner:private-value@localhost/roster", "", undefined])(
    "makes the migration command reject an invalid or missing URL (%s)",
    (value) => {
      const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: value ? validDatabase : "" };
      if (value === undefined) delete env.MIGRATION_DATABASE_URL;
      else env.MIGRATION_DATABASE_URL = value;
      const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], {
        env,
        encoding: "utf8",
        timeout: 10_000,
      });
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(value ? /Invalid environment: MIGRATION_DATABASE_URL/ : /no database configured/);
      expect(result.stderr).not.toContain("private-value");
    },
  );

  it("removes passwords from connection strings", () => {
    expect(redact(validDatabase)).not.toContain("secret");
    expect(redact("not a url")).toBe("<unparseable connection string>");
  });
});

describe("email environment", () => {
  it("defaults the transport to fake under test and console otherwise", () => {
    expect(emailTransport()).toBe("fake");
    process.env.EMAIL_TRANSPORT = "console";
    resetEnvCache();
    expect(emailTransport()).toBe("console");
  });

  it("requires the API key and sender address for resend", () => {
    process.env.EMAIL_TRANSPORT = "resend";
    expect(() => getEnv()).toThrow(/RESEND_API_KEY/);
    process.env.RESEND_API_KEY = "re_key";
    process.env.EMAIL_FROM = "Roster <leave@mail.roster.test>";
    resetEnvCache();
    expect(getEnv().EMAIL_TRANSPORT).toBe("resend");
  });

  it("rejects an APP_URL with a trailing slash or a relative value", () => {
    process.env.APP_URL = "https://roster.example.com/";
    expect(() => getEnv()).toThrow(/APP_URL/);
    process.env.APP_URL = "roster.example.com";
    resetEnvCache();
    expect(() => getEnv()).toThrow(/APP_URL/);
  });

  it("requires https for APP_URL in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    process.env.APP_URL = "http://roster.example.com";
    expect(() => getEnv()).toThrow(/https/);
    process.env.APP_URL = "https://roster.example.com";
    resetEnvCache();
    expect(requireAppUrl()).toBe("https://roster.example.com");
    vi.unstubAllEnvs();
  });

  it("checks presence where the value is used", () => {
    expect(() => requireAppUrl()).toThrow(EnvironmentNotConfigured);
    expect(() => requireJobsSecret()).toThrow(EnvironmentNotConfigured);
  });

  it("requires JOBS_SECRET to be at least 32 characters", () => {
    process.env.JOBS_SECRET = "too-short";
    expect(() => getEnv()).toThrow(/JOBS_SECRET/);
    process.env.JOBS_SECRET = "x".repeat(32);
    resetEnvCache();
    expect(requireJobsSecret()).toHaveLength(32);
  });
});
