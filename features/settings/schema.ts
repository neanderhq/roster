import { z } from "zod";
import { isSupportedTimezone } from "@/lib/dates/timezones";

// Shared by the server and the browser. No server-only imports.

export const updateSettingsSchema = z.object({
  version: z.number().int().min(1),
  companyName: z.string().trim().min(1, "Enter a company name").max(80, "Use at most 80 characters"),
  timezone: z.string().trim().refine(isSupportedTimezone, "Choose a time zone from the list"),
  defaultAnnualAllowance: z.number().int("Use a whole number").min(0, "Use 0 or more").max(366, "Use 366 or fewer"),
  /** The leave year from which a changed default counts. */
  defaultFrom: z.enum(["this", "next"]).default("next"),
  /** Left out, it stays as it is. */
  carryOverLimit: z.number().multipleOf(0.5, "Use whole or half days").min(0, "Use 0 or more").max(366, "Use 366 or fewer").optional(),
  fallbackApproverId: z.string().min(1, "Choose a fallback approver"),
});
/** A picture as base64. Its content is checked in the service. */
export const saveLogoSchema = z.object({ image: z.string().min(1).max(820_000, "Choose a smaller picture").regex(/^[A-Za-z0-9+/]+=*$/, "Choose a picture") });
export const removeLogoSchema = z.object({});
export type UpdateSettingsInput = z.input<typeof updateSettingsSchema>;
