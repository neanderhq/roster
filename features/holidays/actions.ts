"use server";

import { policies } from "@/lib/authz/policies";
import { authorizedAction } from "@/lib/authz/wrap";
import { addHolidaySchema, importHolidaysSchema, bulkHolidaysSchema, deleteHolidaySchema, updateHolidaySchema } from "./schema";
import { addHoliday, addHolidaysBulk, deleteHoliday, previewHolidaysBulk, updateHoliday } from "./service";

export const addHolidayAction = authorizedAction(policies.manageLeaveSettings, addHolidaySchema, (viewer, input) =>
  addHoliday(viewer, input),
);

export const updateHolidayAction = authorizedAction(policies.manageLeaveSettings, updateHolidaySchema, (viewer, input) =>
  updateHoliday(viewer, input),
);

export const deleteHolidayAction = authorizedAction(policies.manageLeaveSettings, deleteHolidaySchema, async (viewer, input) => {
  await deleteHoliday(viewer, input);
  return null;
});

export const previewHolidaysAction = authorizedAction(policies.manageLeaveSettings, bulkHolidaysSchema, (viewer, input) => previewHolidaysBulk(viewer, input), {
  reads: true,
});

export const addHolidaysBulkAction = authorizedAction(policies.manageLeaveSettings, importHolidaysSchema, (viewer, input) =>
  addHolidaysBulk(viewer, input),
);
