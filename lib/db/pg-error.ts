/**
 * SQLSTATE of a `pg` error, or "" when the value is not a PostgreSQL error. Drizzle wraps
 * driver errors in a DrizzleQueryError, so the `cause` chain is followed too.
 */
export function getPostgresCode(error: unknown): string {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && typeof current === "object" && current !== null; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string") return code;
    current = (current as { cause?: unknown }).cause;
  }
  return "";
}

const RETRYABLE_POSTGRES_CODES = new Set(["40001", "40P01"]);

/** True for the two SQLSTATEs that are safe to retry: serialization failure and deadlock. */
export function isSerializationFailure(error: unknown): boolean {
  return RETRYABLE_POSTGRES_CODES.has(getPostgresCode(error));
}
