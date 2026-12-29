"use server";

import { policies } from "@/lib/authz/policies";
import { relationTo } from "@/lib/authz/relationship";
import { authorizedAction } from "@/lib/authz/wrap";
import { editLeaveSchema, previewLeaveSchema, recordLeaveSchema, submitLeaveSchema } from "./schema";
import { editLeave, previewLeave, recordLeaveForEmployee, submitLeave } from "./service";

export const submitLeaveAction = authorizedAction(policies.submitOwnLeave, submitLeaveSchema, (viewer, input) => submitLeave(viewer, input));

export const editLeaveAction = authorizedAction(policies.submitOwnLeave, editLeaveSchema, (viewer, input) => editLeave(viewer, input));

export const previewLeaveAction = authorizedAction(policies.submitOwnLeave, previewLeaveSchema, (viewer, input) => previewLeave(viewer, input), { reads: true });

export const recordLeaveAction = authorizedAction(
  policies.recordLeaveFor,
  recordLeaveSchema,
  (viewer, input) => recordLeaveForEmployee(viewer, input),
  { context: async (viewer, input: { employeeId: string }) => ({ relation: await relationTo(viewer, input.employeeId) }) },
);
