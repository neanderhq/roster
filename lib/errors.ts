import { getPostgresCode } from "./db/pg-error";

export type ErrorCode =
  | "OVERLAP"
  | "DUPLICATE"
  | "IN_USE"
  | "RETRY"
  | "STALE"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "INVALID"
  | "MAINTENANCE"
  | "MANAGER_LOOP"
  | "MANAGER_ROLE"
  | "LAST_HR_ADMIN"
  | "HAS_REPORTS"
  | "FALLBACK_APPROVER"
  | "NEGATIVE_BALANCE"
  | "INVALID_DATES"
  | "PAST_DATE"
  | "CROSSES_YEAR"
  | "NO_WORKING_DAYS"
  | "NO_APPROVER"
  | "INSUFFICIENT_BALANCE"
  | "CONFLICT"
  | "UNKNOWN";

export type FieldErrors = Record<string, string[]>;

/** A failure the UI can show. `message` is safe to display. */
export class DomainError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly fieldErrors?: FieldErrors,
    /** Extra data for the UI, such as the current values behind a STALE failure. */
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

/** Result shape returned by every Server Action; actions never throw raw errors to the UI. */
export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; code: ErrorCode; message: string; fieldErrors?: FieldErrors; details?: Record<string, unknown> };

const PG_MESSAGES: Record<string, { code: ErrorCode; message: string }> = {
  "23P01": { code: "OVERLAP", message: "You already have leave on these dates" },
  "23505": { code: "DUPLICATE", message: "This already exists" },
  "23503": { code: "IN_USE", message: "This record is still referenced" },
  RS001: { code: "MANAGER_LOOP", message: "This would make someone manage a person who manages them" },
  RS002: { code: "MANAGER_ROLE", message: "A manager must have the manager or HR admin role" },
  RS003: { code: "LAST_HR_ADMIN", message: "There must always be at least one active HR admin" },
  RS004: { code: "HAS_REPORTS", message: "Move this person's direct reports to another manager first" },
  RS005: { code: "FALLBACK_APPROVER", message: "The fallback approver must be an active HR admin" },
  "40001": { code: "RETRY", message: "That clashed with another change. Please try again" },
  "40P01": { code: "RETRY", message: "That clashed with another change. Please try again" },
};

/** Maps a PostgreSQL error to a DomainError, or returns null for anything unrecognised. */
export function mapPgError(error: unknown): DomainError | null {
  if (error instanceof DomainError) return error;
  const mapped = PG_MESSAGES[getPostgresCode(error)];
  return mapped ? new DomainError(mapped.code, mapped.message) : null;
}

export function toFailure(error: unknown): Extract<Result<never>, { ok: false }> {
  const domain = mapPgError(error);
  if (!domain) return { ok: false, code: "UNKNOWN", message: "Something went wrong" };
  return {
    ok: false,
    code: domain.code,
    message: domain.message,
    fieldErrors: domain.fieldErrors,
    details: domain.details,
  };
}
