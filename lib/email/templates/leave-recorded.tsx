import { LeaveNotice, dayWord, leavePayloadSchema, previewProps, range, type LeavePayload } from "./leave-notice";

export const leaveRecordedPayloadSchema = leavePayloadSchema;
export type LeaveRecordedPayload = LeavePayload;

export function LeaveRecordedEmail(payload: LeaveRecordedPayload) {
  return (
    <LeaveNotice
      preview="Leave recorded for you"
      lines={[`${payload.actorName ?? "HR"} recorded approved leave for you on ${range(payload)} (${dayWord(payload.days)}).`]}
      action="View your leave"
      link={payload.link}
      footnote={undefined}
    />
  );
}

LeaveRecordedEmail.PreviewProps = previewProps satisfies LeaveRecordedPayload;

export default LeaveRecordedEmail;
