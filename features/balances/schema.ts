import { z } from "zod";

// Shared by the server and the browser. No server-only imports.

const year = z.number().int().min(2000).max(2100);
const staffId = z.string().min(1);

export const setEntitlementSchema = z.object({
  staffId,
  year,
  version: z.number().int().min(1),
  annualAllowance: z.number().int("Use a whole number").min(0, "Use 0 or more").max(366, "Use 366 or fewer"),
  openingBalance: z.number().int("Use a whole number").min(-366, "Use -366 or more").max(366, "Use 366 or fewer"),
});
export type SetEntitlementInput = z.infer<typeof setEntitlementSchema>;

export const applyDefaultAllowanceSchema = z.object({ year });

export const addAdjustmentSchema = z.object({
  staffId,
  year,
  deltaDays: z
    .number()
    .int("Use a whole number of days")
    .min(-366, "Use -366 or more")
    .max(366, "Use 366 or fewer")
    .refine((value) => value !== 0, "Enter a number other than 0"),
  reason: z.string().trim().min(3, "Give a reason of at least 3 characters").max(500, "Use at most 500 characters"),
});
export type AddAdjustmentInput = z.infer<typeof addAdjustmentSchema>;
