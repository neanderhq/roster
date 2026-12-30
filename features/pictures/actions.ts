"use server";

import { policies } from "@/lib/authz/policies";
import { authorizedAction } from "@/lib/authz/wrap";
import { removePicture, removePictureSchema, savePicture, savePictureSchema } from "./service";

export const savePictureAction = authorizedAction(policies.changePicture, savePictureSchema, savePicture, { context: (_viewer, input: { personId: string }) => input });

export const removePictureAction = authorizedAction(
  policies.changePicture,
  removePictureSchema,
  async (viewer, input) => {
    await removePicture(viewer, input.personId);
    return null;
  },
  { context: (_viewer, input: { personId: string }) => input },
);
