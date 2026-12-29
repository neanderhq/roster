import { z } from "zod";

const optionalText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" ? value.trim() : value ?? ""),
    z.string().max(max, `Use at most ${max} characters`).transform((value) => (value === "" ? null : value)),
  );

const emailText = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address"));

const blank = (value: unknown) => value === null || value === undefined || String(value).trim() === "";
/** "HR admin", "hr-admin" and "HR_ADMIN" all mean hr_admin; a blank cell means employee. Anything else is an error. */
const roleText = z.preprocess(
  (value) => (blank(value) ? "employee" : String(value).trim().toLowerCase().replaceAll(/[\s-]+/g, "_")),
  z.enum(["employee", "manager", "hr_admin"], "Use employee, manager or hr_admin"),
);
/** Whole or half days. A blank cell reads as 0 here and is left alone when the import is applied. */
const dayCount = (what: string, min: number) =>
  z.preprocess(
    (value) => (blank(value) ? 0 : Number(value)),
    z.number(`${what} must be a number`).multipleOf(0.5, `${what} must be whole or half days`).min(min, `${what} must be ${min} or more`).max(366, `${what} must be 366 or less`),
  );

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
  role: roleText,
  annual_allowance: dayCount("Annual allowance", 0),
  opening_balance: dayCount("Opening balance", -366),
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
  /** This year's figures, to show what the file changes. */
  annualAllowance: z.number().optional(),
  openingBalance: z.number().optional(),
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
