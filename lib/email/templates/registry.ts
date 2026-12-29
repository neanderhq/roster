import type { ReactElement } from "react";
import type { z } from "zod";
import { InvitationEmail, invitationPayloadSchema } from "./invitation";
import { LeaveAutoWithdrawnEmail, leaveAutoWithdrawnPayloadSchema } from "./leave-auto-withdrawn";
import { LeaveCancelledEmail, leaveCancelledPayloadSchema } from "./leave-cancelled";
import { LeaveCancelledByHrEmail, leaveCancelledByHrPayloadSchema } from "./leave-cancelled-by-hr";
import { LeaveRecordedEmail, leaveRecordedPayloadSchema } from "./leave-recorded";
import { RequestApprovedEmail, requestApprovedPayloadSchema } from "./request-approved";
import { RequestChangedEmail, requestChangedPayloadSchema } from "./request-changed";
import { RequestRejectedEmail, requestRejectedPayloadSchema } from "./request-rejected";
import { RequestReminderEmail, requestReminderPayloadSchema } from "./request-reminder";
import { RequestWithdrawnEmail, requestWithdrawnPayloadSchema } from "./request-withdrawn";
import { RequestSubmittedEmail, requestSubmittedPayloadSchema } from "./request-submitted";
import { PasswordChangedEmail, passwordChangedPayloadSchema } from "./password-changed";
import { PasswordResetEmail, passwordResetPayloadSchema } from "./password-reset";
import { TestEmail, testPayloadSchema } from "./test-email";

type TemplateDefinition<Schema extends z.ZodType> = {
  payloadSchema: Schema;
  subject: (payload: z.infer<Schema>) => string;
  component: (payload: z.infer<Schema>) => ReactElement;
};

function define<Schema extends z.ZodType>(definition: TemplateDefinition<Schema>) {
  return definition;
}

/** Phases 3 and 7 add their kinds here. */
export const registry = {
  test: define({
    payloadSchema: testPayloadSchema,
    subject: () => "Neander Employee Directory & Leave test email",
    component: (payload) => TestEmail(payload),
  }),
  invitation: define({
    payloadSchema: invitationPayloadSchema,
    subject: (payload) => `${payload.inviter} invited you to Neander Employee Directory & Leave`,
    component: (payload) => InvitationEmail(payload),
  }),
  password_reset: define({
    payloadSchema: passwordResetPayloadSchema,
    subject: () => "Reset your Neander Employee Directory & Leave password",
    component: (payload) => PasswordResetEmail(payload),
  }),
  password_changed: define({
    payloadSchema: passwordChangedPayloadSchema,
    subject: () => "Your Neander Employee Directory & Leave password was changed",
    component: () => PasswordChangedEmail(),
  }),
  request_submitted: define({
    payloadSchema: requestSubmittedPayloadSchema,
    subject: (payload) => `Leave request from ${payload.employeeName}`,
    component: (payload) => RequestSubmittedEmail(payload),
  }),
  request_changed: define({
    payloadSchema: requestChangedPayloadSchema,
    subject: (payload) => `Leave request changed: ${payload.employeeName}`,
    component: (payload) => RequestChangedEmail(payload),
  }),
  request_approved: define({
    payloadSchema: requestApprovedPayloadSchema,
    subject: () => "Your leave was approved",
    component: (payload) => RequestApprovedEmail(payload),
  }),
  request_rejected: define({
    payloadSchema: requestRejectedPayloadSchema,
    subject: () => "Your leave was not approved",
    component: (payload) => RequestRejectedEmail(payload),
  }),
  request_reminder: define({
    payloadSchema: requestReminderPayloadSchema,
    subject: (payload) => `Reminder: leave request from ${payload.employeeName}`,
    component: (payload) => RequestReminderEmail(payload),
  }),
  request_withdrawn: define({
    payloadSchema: requestWithdrawnPayloadSchema,
    subject: (payload) => `Leave request withdrawn: ${payload.employeeName}`,
    component: (payload) => RequestWithdrawnEmail(payload),
  }),
  leave_cancelled: define({
    payloadSchema: leaveCancelledPayloadSchema,
    subject: (payload) => `Approved leave cancelled: ${payload.employeeName}`,
    component: (payload) => LeaveCancelledEmail(payload),
  }),
  leave_cancelled_by_hr: define({
    payloadSchema: leaveCancelledByHrPayloadSchema,
    subject: (payload) => `Approved leave cancelled: ${payload.employeeName}`,
    component: (payload) => LeaveCancelledByHrEmail(payload),
  }),
  leave_recorded: define({
    payloadSchema: leaveRecordedPayloadSchema,
    subject: () => "Leave recorded for you",
    component: (payload) => LeaveRecordedEmail(payload),
  }),
  leave_auto_withdrawn: define({
    payloadSchema: leaveAutoWithdrawnPayloadSchema,
    subject: (payload) => `Leave request withdrawn: ${payload.employeeName}`,
    component: (payload) => LeaveAutoWithdrawnEmail(payload),
  }),
};

export type EmailKind = keyof typeof registry;

export function isEmailKind(kind: string): kind is EmailKind {
  return Object.hasOwn(registry, kind);
}
