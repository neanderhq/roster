import { afterEach, describe, expect, it } from "vitest";
import {
  DatabaseNotConfigured,
  getEnv,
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
