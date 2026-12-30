import { z } from "zod";

// Shared by the server and the browser. No server-only imports.

const year = z.number().int().min(2000).max(2100);
const staffId = z.string().min(1);

export const setEntitlementSchema = z.object({
  staffId,
  year,
  version: z.number().int().min(1),
  annualAllowance: z.number().multipleOf(0.5, "Use whole or half days").min(0, "Use 0 or more").max(366, "Use 366 or fewer"),
  openingBalance: z.number().multipleOf(0.5, "Use whole or half days").min(-366, "Use -366 or more").max(366, "Use 366 or fewer"),
});
export type SetEntitlementInput = z.infer<typeof setEntitlementSchema>;

export const previewCarryOverSchema = z.object({ from: year });
export const applyCarryOverSchema = z.object({ from: year, stamp: z.string().length(64) });

export const addAdjustmentSchema = z.object({
  staffId,
  year,
  deltaDays: z
    .number()
    .multipleOf(0.5, "Use whole or half days")
    .min(-366, "Use -366 or more")
    .max(366, "Use 366 or fewer")
    .refine((value) => value !== 0, "Enter a number other than 0"),
  reason: z.string().trim().min(3, "Give a reason of at least 3 characters").max(500, "Use at most 500 characters"),
});
export type AddAdjustmentInput = z.infer<typeof addAdjustmentSchema>;
