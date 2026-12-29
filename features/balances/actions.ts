"use server";

import { policies } from "@/lib/authz/policies";
import { authorizedAction } from "@/lib/authz/wrap";
import { addAdjustmentSchema, setEntitlementSchema } from "./schema";
import { addAdjustment, setEntitlement } from "./service";

export const setEntitlementAction = authorizedAction(policies.manageLeaveSettings, setEntitlementSchema, (viewer, input) =>
  setEntitlement(viewer, input),
);

export const addAdjustmentAction = authorizedAction(policies.manageLeaveSettings, addAdjustmentSchema, (viewer, input) =>
  addAdjustment(viewer, input),
);
