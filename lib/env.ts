import { z } from "zod";

/**
 * Pure validator, deliberately not marked `server-only`: the startup migrator, CLI
 * scripts and tests all use it. Modules that open connections carry the marker.
 *
 * Validation is lazy: `pnpm check`, `lint`, `build` and the container smoke test run
 * with no database configured, so nothing may throw at import time. A variable that is
 * present but invalid fails fast on first use; a missing database URL is allowed and
 * only surfaces as `DatabaseNotConfigured` when something actually needs it.
 */
export class DatabaseNotConfigured extends Error {
  constructor(message = "DATABASE_URL is not configured") {
    super(message);
    this.name = "DatabaseNotConfigured";
  }
}

// `FOO=` in a .env file means "unset".
const emptyToUndefined = (value: unknown) => (value === "" ? undefined : value);

const connectionString = z
  .string()
  .refine(
    (value) => value.startsWith("postgresql://") || value.startsWith("postgres://"),
    { message: "expected a postgresql:// or postgres:// connection string" },
  );

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  /** Pooled connection as the DML-only application role `roster_app`. */
  DATABASE_URL: z.preprocess(emptyToUndefined, connectionString.optional()),
  /** Direct connection as the owner role; used by the migrator and restore tools. */
  MIGRATION_DATABASE_URL: z.preprocess(emptyToUndefined, connectionString.optional()),
  /** `1` makes every Server Action read-only during recovery. */
  MAINTENANCE_MODE: z.preprocess(emptyToUndefined, z.literal("1").optional()),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

/** Validated view of `process.env`, memoised and never read at import time. */
export function getEnv(): Env {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "environment"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment: ${issues}`);
  }
  cached = parsed.data;
  return cached;
}

export function resetEnvCache(): void {
  cached = undefined;
}

/** Connection string for application queries. */
export function requireDatabaseUrl(): string {
  const { DATABASE_URL } = getEnv();
  if (!DATABASE_URL) throw new DatabaseNotConfigured();
  return DATABASE_URL;
}

/** Owner URL if one is configured, else the application URL, else undefined. */
export function optionalMigrationUrl(): string | undefined {
  const { MIGRATION_DATABASE_URL, DATABASE_URL } = getEnv();
  return MIGRATION_DATABASE_URL ?? DATABASE_URL;
}

export function migrationDatabaseUrl(): string {
  const url = optionalMigrationUrl();
  if (!url) throw new DatabaseNotConfigured("MIGRATION_DATABASE_URL is not configured");
  return url;
}

/** Strips the password so a connection string is safe to log. */
export function redact(value: string): string {
  try {
    const url = new URL(value);
    if (url.password) url.password = "***";
    return url.toString();
  } catch {
    return "<unparseable connection string>";
  }
}
