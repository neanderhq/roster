import { z } from "zod";

// Shared by the server and the browser. No server-only imports.

// Malformed dates are reported by the service as INVALID_DATES.
const isoDate = z.string().min(1, "Choose a date").max(20);
const note = z
  .string()
  .trim()
  .max(1000, "Use at most 1000 characters")
  .nullish()
  .transform((value) => value || null);

export const submitLeaveSchema = z.object({
  startDate: isoDate,
  endDate: isoDate,
  note,
  idempotencyKey: z.string().uuid(),
});
export type SubmitLeaveInput = z.infer<typeof submitLeaveSchema>;

export const editLeaveSchema = z.object({
  requestId: z.string().uuid(),
  version: z.number().int().min(1),
  startDate: isoDate,
  endDate: isoDate,
  note,
});
export type EditLeaveInput = z.infer<typeof editLeaveSchema>;

export const recordLeaveSchema = z.object({
  employeeId: z.string().min(1),
  startDate: isoDate,
  endDate: isoDate,
  note,
});
export type RecordLeaveInput = z.infer<typeof recordLeaveSchema>;

export const previewLeaveSchema = z.object({
  startDate: isoDate,
  endDate: isoDate,
  requestId: z.string().uuid().optional(),
});
export type PreviewLeaveInput = z.infer<typeof previewLeaveSchema>;
