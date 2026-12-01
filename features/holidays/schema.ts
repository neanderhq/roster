import { z } from "zod";
import { parseIsoDate } from "@/lib/dates/iso";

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
export const bulkHolidaysSchema = z.object({ text: z.string().max(20_000, "Paste at most 20,000 characters") });
