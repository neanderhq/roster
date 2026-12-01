import { afterEach, describe, expect, it, vi } from "vitest";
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
