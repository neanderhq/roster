import { z } from "zod";
import { WEEKDAYS_PATTERN } from "@/lib/dates/working-days";
import { parseIsoDate } from "@/lib/dates/iso";
import { ROLES } from "@/lib/auth/permissions";

// Shared by the server (actions, service) and the browser (React Hook Form). No server-only imports.

const name = z.string().trim().min(1, "Enter a name").max(120);
const email = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address"));

/** ISO weekdays in order, "12345" for Monday to Friday. */
const workingWeekdays = z.string().regex(WEEKDAYS_PATTERN, "Choose at least one working day");

/** The first day at work. */
const startDate = z.string().refine((value) => parseIsoDate(value) !== null, "Enter a real date");

export const inviteInputSchema = z.object({
  name,
  email,
  role: z.enum(ROLES),
  departmentId: z.uuid().optional(),
  managerId: z.string().min(1).optional(),
  jobTitle: z.string().trim().max(120).nullable().optional(),
  workingWeekdays: workingWeekdays.optional(),
  startDate: startDate.nullable().optional(),
});
export type InviteInput = z.input<typeof inviteInputSchema>;

export const updateStaffSchema = z.object({
  userId: z.string().min(1),
  version: z.number().int().min(1),
  name,
  email,
  jobTitle: z.string().trim().max(120).nullable(),
  departmentId: z.uuid().nullable(),
  managerId: z.string().min(1).nullable(),
  role: z.enum(ROLES),
  /** Left out, they stay as they are. */
  workingWeekdays: workingWeekdays.optional(),
  startDate: startDate.nullable().optional(),
});
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;

/** What the form edits: selects use "" for "none". */
export const staffFormSchema = z.object({
  name,
  email,
  jobTitle: z.string().trim().max(120),
  departmentId: z.string(),
  managerId: z.string(),
  role: z.enum(ROLES),
  workingWeekdays,
  startDate: z.literal("").or(startDate),
});
export type StaffFormValues = z.input<typeof staffFormSchema>;

export const departmentNameSchema = z.string().trim().min(1, "Enter a name").max(80);

export const deactivateSchema = z.object({
  userId: z.string().min(1),
  version: z.number().int().min(1),
  reason: z.string().trim().min(3, "Give a reason of at least 3 characters").max(500, "Use at most 500 characters"),
  reassign: z.array(z.object({ reportId: z.string().min(1), newManagerId: z.string().min(1).nullable() })).max(500),
});
export type DeactivateInput = z.infer<typeof deactivateSchema>;

export const reactivateSchema = z.object({ userId: z.string().min(1), version: z.number().int().min(1) });
