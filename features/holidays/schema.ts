import { z } from "zod";
import { parseIsoDate } from "@/lib/dates/iso";
import { MAX_TEXT } from "./parse";

// Shared by the server and the browser. No server-only imports.

const holidayName = z.string().trim().min(1, "Enter a name").max(80, "Use at most 80 characters");
const holidayDate = z
  .string()
  .trim()
  .refine((value) => parseIsoDate(value) !== null, "Enter a real date as YYYY-MM-DD");

export const addHolidaySchema = z.object({ date: holidayDate, name: holidayName });
export const updateHolidaySchema = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
  date: holidayDate,
  name: holidayName,
});
export const deleteHolidaySchema = z.object({ id: z.uuid() });
const bulkText = { text: z.string().max(MAX_TEXT, "This list is too long. Use at most 500 holidays at a time."), order: z.enum(["day", "month"]).optional() };
export const bulkHolidaysSchema = z.object(bulkText);
/** `expected` is what the preview showed, so nobody saves something else than they saw. */
export const importHolidaysSchema = z.object({ ...bulkText, expected: z.object({ added: z.number().int().min(0), renamed: z.number().int().min(0) }) });
