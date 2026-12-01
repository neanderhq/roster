"use server";

import { policies } from "@/lib/authz/policies";
import { authorizedAction } from "@/lib/authz/wrap";
import { updateSettingsSchema } from "./schema";
import { updateSettings } from "./service";

export const updateSettingsAction = authorizedAction(policies.manageLeaveSettings, updateSettingsSchema, (viewer, input) =>
  updateSettings(viewer, input),
);
