"use server";

import { policies } from "@/lib/authz/policies";
import { authorizedAction } from "@/lib/authz/wrap";
import { removeLogoSchema, saveLogoSchema, updateSettingsSchema } from "./schema";
import { removeLogo, saveLogo, updateSettings } from "./service";

export const updateSettingsAction = authorizedAction(policies.manageLeaveSettings, updateSettingsSchema, (viewer, input) =>
  updateSettings(viewer, input),
);

export const saveLogoAction = authorizedAction(policies.manageLeaveSettings, saveLogoSchema, (viewer, input) => saveLogo(viewer, input.image));

export const removeLogoAction = authorizedAction(policies.manageLeaveSettings, removeLogoSchema, async (viewer) => {
  await removeLogo(viewer);
  return null;
});
