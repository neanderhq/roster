import { z } from "zod";

// Shared by the server and the browser. No server-only imports.

const requestId = z.string().uuid();
const version = z.number().int().min(1);

export const approveSchema = z.object({ requestId, version });
/** With the dates the person saw, a change that left them alone, such as a new note, does not stop a withdrawal. */
export const withdrawSchema = z.object({ requestId, version, dates: z.object({ start: z.string(), end: z.string() }).optional() });
export const rejectSchema = z.object({
  requestId,
  version,
  note: z.string().trim().min(1, "Say why you are rejecting this").max(500, "Use at most 500 characters"),
});
export const cancelSchema = z.object({
  requestId,
  version,
  reason: z
    .string()
    .trim()
    .max(500, "Use at most 500 characters")
    .nullish()
    .transform((value) => value || null),
});
export const queueSchema = z.object({ page: z.number().int().min(1).default(1) });
