"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { policies } from "@/lib/authz/policies";
import { authorizedAction } from "@/lib/authz/wrap";
import { deactivateSchema, inviteInputSchema, reactivateSchema, updateStaffSchema } from "./schema";
import {
  createDepartment,
  deactivateStaff,
  deleteDepartment,
  invitationLink,
  invitationResult,
  passwordLink,
  inviteStaff,
  reactivateStaff,
  renameDepartment,
  resendInvite,
  removeInvited,
  revokeInvite,
  setDepartmentArchived,
  updateStaff,
} from "./service";

const asSchema = <T extends z.ZodType>(schema: T) => schema as unknown as z.ZodType<z.output<T>, unknown>;

export const inviteStaffAction = authorizedAction(policies.manageStaff, asSchema(inviteInputSchema), async (viewer, input) => {
  return invitationResult(await inviteStaff(viewer, input));
});

export const updateStaffAction = authorizedAction(policies.manageStaff, asSchema(updateStaffSchema), (viewer, input) =>
  updateStaff(viewer, input),
);

const staffIdSchema = z.object({ userId: z.string().min(1) });

export const resendInviteAction = authorizedAction(policies.manageStaff, staffIdSchema, async (viewer, { userId }) => {
  return invitationResult(await resendInvite(viewer, userId));
});

export const invitationLinkAction = authorizedAction(policies.manageStaff, staffIdSchema, async (viewer, { userId }) => ({ link: await invitationLink(viewer, userId) }));

export const passwordLinkAction = authorizedAction(policies.manageStaff, staffIdSchema, async (viewer, { userId }) => ({ link: await passwordLink(viewer, userId) }));

export const revokeInviteAction = authorizedAction(policies.manageStaff, staffIdSchema, async (viewer, { userId }) => {
  await revokeInvite(viewer, userId);
  return null;
});

export const removeInvitedAction = authorizedAction(policies.manageStaff, asSchema(reactivateSchema), async (viewer, input) => {
  await removeInvited(viewer, input);
  return null;
});

export const createDepartmentAction = authorizedAction(
  policies.manageStaff,
  z.object({ name: z.string() }),
  (viewer, { name }) => createDepartment(viewer, name),
);

export const renameDepartmentAction = authorizedAction(
  policies.manageStaff,
  z.object({ id: z.uuid(), version: z.number().int().min(1), name: z.string() }),
  (viewer, input) => renameDepartment(viewer, input),
);

export const archiveDepartmentAction = authorizedAction(policies.manageStaff, z.object({ id: z.uuid(), archived: z.boolean() }), async (viewer, input) => {
  await setDepartmentArchived(viewer, input);
  return null;
});

export const deleteDepartmentAction = authorizedAction(
  policies.manageStaff,
  z.object({ id: z.uuid() }),
  async (viewer, { id }) => {
    await deleteDepartment(viewer, id);
    return null;
  },
);

export const deactivateStaffAction = authorizedAction(policies.manageStaff, asSchema(deactivateSchema), async (viewer, input) =>
  deactivateStaff(viewer, input, await headers()),
);

export const reactivateStaffAction = authorizedAction(policies.manageStaff, asSchema(reactivateSchema), async (viewer, input) =>
  reactivateStaff(viewer, input, await headers()),
);
