"use server";

import { policies } from "@/lib/authz/policies";
import { authorizedAction } from "@/lib/authz/wrap";
import { applyCarryOver, previewCarryOver } from "./carry-over";
import { addAdjustmentSchema, applyCarryOverSchema, previewCarryOverSchema, setEntitlementSchema } from "./schema";
import { addAdjustment, setEntitlement } from "./service";

export const setEntitlementAction = authorizedAction(policies.manageLeaveSettings, setEntitlementSchema, (viewer, input) =>
  setEntitlement(viewer, input),
);

export const previewCarryOverAction = authorizedAction(policies.manageLeaveSettings, previewCarryOverSchema, (viewer, input) => previewCarryOver(viewer, input), { reads: true });

export const applyCarryOverAction = authorizedAction(policies.manageLeaveSettings, applyCarryOverSchema, (viewer, input) => applyCarryOver(viewer, input));

export const addAdjustmentAction = authorizedAction(policies.manageLeaveSettings, addAdjustmentSchema, (viewer, input) =>
  addAdjustment(viewer, input),
);
