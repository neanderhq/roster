import { z } from "zod";
import { LEAVE_KINDS } from "@/lib/leave-kinds";

// Shared by the server and the browser. No server-only imports.

// Malformed dates are reported by the service as INVALID_DATES.
const isoDate = z.string().min(1, "Choose a date").max(20);
const note = z
  .string()
  .trim()
  .max(1000, "Use at most 1000 characters")
  .nullish()
  .transform((value) => value || null);

/** What a request covers. Left out, it is whole days of annual leave. */
const covers = {
  kind: z.enum(LEAVE_KINDS).default("annual"),
  startDate: isoDate,
  endDate: isoDate,
  startsAtNoon: z.boolean().default(false),
  endsAtNoon: z.boolean().default(false),
};

export const submitLeaveSchema = z.object({
  ...covers,
  note,
  idempotencyKey: z.string().uuid(),
});
export type SubmitLeaveInput = z.input<typeof submitLeaveSchema>;

export const editLeaveSchema = z.object({
  requestId: z.string().uuid(),
  version: z.number().int().min(1),
  ...covers,
  // Left out, these stay as they are.
  kind: z.enum(LEAVE_KINDS).optional(),
  startsAtNoon: z.boolean().optional(),
  endsAtNoon: z.boolean().optional(),
  note,
});
export type EditLeaveInput = z.input<typeof editLeaveSchema>;

export const recordLeaveSchema = z.object({
  employeeId: z.string().min(1),
  ...covers,
  note,
});
export type RecordLeaveInput = z.input<typeof recordLeaveSchema>;

export const previewLeaveSchema = z.object({
  ...covers,
  requestId: z.string().uuid().optional(),
});
export type PreviewLeaveInput = z.input<typeof previewLeaveSchema>;
