/** SQLSTATE of a `pg` error, or "" when the value is not a PostgreSQL error. */
export function getPostgresCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return "";
}

const RETRYABLE_POSTGRES_CODES = new Set(["40001", "40P01"]);

/** True for the two SQLSTATEs that are safe to retry: serialization failure and deadlock. */
export function isSerializationFailure(error: unknown): boolean {
  return RETRYABLE_POSTGRES_CODES.has(getPostgresCode(error));
}
