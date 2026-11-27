import type { z } from "zod";
import { DomainError, type FieldErrors } from "./errors";
import type { Viewer } from "./authz/viewer";

/** Services re-check the role even though the action wrapper already did (defence in depth). */
export function requireHr(actor: Viewer): void {
  if (actor.role !== "hr_admin") throw new DomainError("FORBIDDEN", "You cannot do that");
}

export function validationError(error: z.ZodError): DomainError {
  const fieldErrors: FieldErrors = {};
  for (const issue of error.issues) (fieldErrors[String(issue.path[0] ?? "form")] ??= []).push(issue.message);
  return new DomainError("INVALID", "Check the highlighted fields", fieldErrors);
}
