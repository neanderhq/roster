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
  fallbackApproverId: z.string().min(1, "Choose a fallback approver"),
});
export type UpdateSettingsInput = z.input<typeof updateSettingsSchema>;
