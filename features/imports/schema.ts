import { z } from "zod";

const optionalText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" ? value.trim() : value ?? ""),
    z.string().max(max, `Use at most ${max} characters`).transform((value) => (value === "" ? null : value)),
  );

const emailText = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address"));

export const importRowSchema = z.object({
  email: emailText,
  full_name: z.string().trim().min(1, "Enter a full name").max(120, "Use at most 120 characters"),
  job_title: optionalText(120),
  department: optionalText(80),
  manager_email: z
    .union([z.string(), z.null(), z.undefined()])
    .transform((value) => (typeof value === "string" ? value.trim().toLowerCase() : value ?? null))
    .refine((value) => !value || emailText.safeParse(value).success, "Enter a valid manager email")
    .transform((value) => (value ? value : null))
    .nullable()
    .optional(),
  role: z.enum(["employee", "manager", "hr_admin"]).catch("employee"),
  annual_allowance: z.coerce.number().int("Annual allowance must be a whole number").min(0).max(366).catch(0),
  opening_balance: z.coerce.number().int("Opening balance must be a whole number").min(-366).max(366).catch(0),
});
export type ImportRow = z.infer<typeof importRowSchema>;

export const existingStaffSchema = z.object({
  id: z.string().min(1),
  email: z.string().trim().toLowerCase(),
  name: z.string().min(1),
  jobTitle: z.string().nullable(),
  departmentName: z.string().nullable(),
  managerId: z.string().nullable(),
  role: z.enum(["employee", "manager", "hr_admin"]),
  status: z.enum(["invited", "active", "deactivated"]),
});
export type ExistingStaff = z.infer<typeof existingStaffSchema>;

export const uploadImportSchema = z.object({
  filename: z.string().trim().min(1, "Choose a file").max(120, "Use a file name of at most 120 characters"),
  content: z
    .string()
    .min(1, "Choose a file")
    .refine((value) => new TextEncoder().encode(value).length <= 1024 * 1024, "The file must be 1 MB or smaller"),
});
export type UploadImportInput = z.infer<typeof uploadImportSchema>;

export const applyImportSchema = z.object({
  batchId: z.uuid(),
  sendInvites: z.boolean(),
});
export type ApplyImportInput = z.infer<typeof applyImportSchema>;

export const cancelImportSchema = z.object({ batchId: z.uuid() });
export type CancelImportInput = z.infer<typeof cancelImportSchema>;
