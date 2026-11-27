"use server";

import { policies } from "@/lib/authz/policies";
import { authorizedAction } from "@/lib/authz/wrap";
import { retryAllSchema, retryEmailSchema } from "./schema";
import { retryAllFailed, retryEmail } from "./service";

export const retryEmailAction = authorizedAction(policies.manageEmailDelivery, retryEmailSchema, (viewer, input) => retryEmail(viewer, input.id));

export const retryAllFailedAction = authorizedAction(policies.manageEmailDelivery, retryAllSchema, (viewer) => retryAllFailed(viewer));
