import { LeaveNotice, dayWord, leavePayloadSchema, previewProps, range, type LeavePayload } from "./leave-notice";

export const requestReminderPayloadSchema = leavePayloadSchema;

export function RequestReminderEmail(payload: LeavePayload) {
  return (
    <LeaveNotice
      preview="A leave request is still waiting for you"
      lines={[`${payload.employeeName} is still waiting for your decision on leave for ${range(payload)} (${dayWord(payload.days)}).`]}
      action="Review the request"
      link={payload.link}
    />
  );
}

RequestReminderEmail.PreviewProps = previewProps satisfies LeavePayload;

export default RequestReminderEmail;
