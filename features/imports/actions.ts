"use server";

import { policies } from "@/lib/authz/policies";
import { authorizedAction } from "@/lib/authz/wrap";
import { applyImportSchema, cancelImportSchema, uploadImportSchema } from "./schema";
import { applyBatch, cancelBatch, createPreview } from "./service";

export const uploadImportAction = authorizedAction(policies.manageStaff, uploadImportSchema, (viewer, input) =>
  createPreview(viewer, input),
);

export const applyImportAction = authorizedAction(policies.manageStaff, applyImportSchema, (viewer, input) =>
  applyBatch(viewer, input),
);

export const cancelImportAction = authorizedAction(policies.manageStaff, cancelImportSchema, async (viewer, input) => {
  await cancelBatch(viewer, input);
  return null;
});
