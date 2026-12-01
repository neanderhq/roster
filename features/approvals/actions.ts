"use server";

import { policies } from "@/lib/authz/policies";
import { authorizedAction } from "@/lib/authz/wrap";
import { approveSchema, cancelSchema, rejectSchema, withdrawSchema } from "./schema";
import { decideContextFor, requestViewFor, todayForCompany } from "./queries";
import { approveLeave, cancelLeave, rejectLeave, withdrawLeave } from "./service";

const decide = { context: (_viewer: unknown, input: { requestId: string }) => decideContextFor(input.requestId) };

export const approveAction = authorizedAction(policies.decide, approveSchema, (viewer, input) => approveLeave(viewer, input), decide);

export const rejectAction = authorizedAction(policies.decide, rejectSchema, (viewer, input) => rejectLeave(viewer, input), decide);

export const withdrawAction = authorizedAction(policies.withdraw, withdrawSchema, (viewer, input) => withdrawLeave(viewer, input), {
  context: async (_viewer, input: { requestId: string }) => {
    const request = await requestViewFor(input.requestId);
    // Judged as the caller saw it (pending), so a repeated withdraw reaches the service as a replay.
    return { ...request, status: request.employeeId ? "pending" : "" };
  },
});

export const cancelAction = authorizedAction(policies.cancel, cancelSchema, (viewer, input) => cancelLeave(viewer, input), {
  context: async (_viewer, input: { requestId: string }) => {
    const request = await requestViewFor(input.requestId);
    // The service decides replays by status; the policy sees the status the caller expects.
    return { request: { ...request, status: request.employeeId ? "approved" : "" }, today: await todayForCompany() };
  },
});
