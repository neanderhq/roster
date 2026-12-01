import { z } from "zod";

/**
 * Pure validator, deliberately not marked `server-only`: the explicit migrator, CLI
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
  /** Owner connection, validated only by the migration/admin accessors. */
  MIGRATION_DATABASE_URL: z.preprocess(emptyToUndefined, z.string().optional()),
  /** `1` makes every Server Action read-only during recovery. */
  MAINTENANCE_MODE: z.preprocess(emptyToUndefined, z.literal("1").optional()),
  /** Canonical origin; email links are built from it. HTTPS in production, never a trailing slash. */
  APP_URL: z.preprocess(emptyToUndefined, z.string().optional()),
  /** `resend` sends for real, `console` logs a redacted line, `fake` keeps messages in memory. */
  EMAIL_TRANSPORT: z.preprocess(emptyToUndefined, z.enum(["resend", "console", "fake"]).optional()),
  RESEND_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  /** Sender header, for example `Roster <leave@mail.example.com>`. */
  EMAIL_FROM: z.preprocess(emptyToUndefined, z.string().optional()),
  /** Signs session and token material for Better Auth. At least 32 characters. */
  BETTER_AUTH_SECRET: z.preprocess(emptyToUndefined, z.string().min(32).optional()),
  /** Bearer secret for `POST /api/jobs/outbox`. */
  JOBS_SECRET: z.preprocess(emptyToUndefined, z.string().min(32).optional()),
  /** E2E only: freezes the clock at this ISO instant (needs ROSTER_ALLOW_FIXED_CLOCK=1). */
  ROSTER_FIXED_NOW: z.preprocess(emptyToUndefined, z.iso.datetime({ offset: true }).optional()),
  ROSTER_ALLOW_FIXED_CLOCK: z.preprocess(emptyToUndefined, z.literal("1").optional()),
}).superRefine((env, context) => {
  if (env.APP_URL !== undefined) {
    let origin: URL | undefined;
    try {
      origin = new URL(env.APP_URL);
    } catch {
      context.addIssue({ code: "custom", path: ["APP_URL"], message: "expected an absolute URL" });
    }
    if (origin) {
      if (env.APP_URL.endsWith("/")) {
        context.addIssue({ code: "custom", path: ["APP_URL"], message: "must not end with a slash" });
      }
      // Plain http is accepted only for a local origin, which the E2E container uses.
      const local = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
      if (env.NODE_ENV === "production" && origin.protocol !== "https:" && !local) {
        context.addIssue({ code: "custom", path: ["APP_URL"], message: "must use https in production" });
      }
    }
  }
  if (env.EMAIL_TRANSPORT === "resend") {
    for (const name of ["RESEND_API_KEY", "EMAIL_FROM"] as const) {
      if (!env[name]) {
        context.addIssue({ code: "custom", path: [name], message: "required when EMAIL_TRANSPORT=resend" });
      }
    }
  }
  // A frozen clock must never reach production: it is only accepted for local origins.
  if (env.ROSTER_ALLOW_FIXED_CLOCK !== "1") return;
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(env.APP_URL ?? "");
  if (!local) {
    context.addIssue({
      code: "custom",
      path: ["ROSTER_ALLOW_FIXED_CLOCK"],
      message: "refused unless APP_URL starts with http://localhost or http://127.0.0.1",
    });
  }
});

export type Env = z.infer<typeof envSchema>;

export class EnvironmentNotConfigured extends Error {
  constructor(name: string) {
    super(`${name} is not configured`);
    this.name = "EnvironmentNotConfigured";
  }
}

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

/**
 * Presence is checked where a value is used, not in the schema, so the container smoke
 * tests and the startup migrator still run in production with no mail settings.
 */
export function requireAppUrl(): string {
  const { APP_URL } = getEnv();
  if (!APP_URL) throw new EnvironmentNotConfigured("APP_URL");
  return APP_URL;
}

export function requireAuthSecret(): string {
  const { BETTER_AUTH_SECRET } = getEnv();
  if (!BETTER_AUTH_SECRET) throw new EnvironmentNotConfigured("BETTER_AUTH_SECRET");
  return BETTER_AUTH_SECRET;
}

export function requireJobsSecret(): string {
  const { JOBS_SECRET } = getEnv();
  if (!JOBS_SECRET) throw new EnvironmentNotConfigured("JOBS_SECRET");
  return JOBS_SECRET;
}

export type EmailTransportName = "resend" | "console" | "fake";

/** `fake` under test, `console` otherwise, unless EMAIL_TRANSPORT says so. */
export function emailTransport(): EmailTransportName {
  const { EMAIL_TRANSPORT, NODE_ENV } = getEnv();
  return EMAIL_TRANSPORT ?? (NODE_ENV === "test" ? "fake" : "console");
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
  if (MIGRATION_DATABASE_URL === undefined) return DATABASE_URL;
  const parsed = connectionString.safeParse(MIGRATION_DATABASE_URL);
  if (!parsed.success) {
    throw new Error("Invalid environment: MIGRATION_DATABASE_URL: expected a postgresql:// or postgres:// connection string");
  }
  return parsed.data;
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
