import { LeaveNotice, dayWord, leavePayloadSchema, previewProps, range, type LeavePayload } from "./leave-notice";

export const leaveAutoWithdrawnPayloadSchema = leavePayloadSchema;
export type LeaveAutoWithdrawnPayload = LeavePayload;

export function LeaveAutoWithdrawnEmail(payload: LeaveAutoWithdrawnPayload) {
  return (
    <LeaveNotice
      preview="A leave request was withdrawn"
      lines={[`The leave request of ${payload.employeeName} on ${range(payload)} (${dayWord(payload.days)} requested) was withdrawn because every requested day is now a company holiday or a day off.`]}
      action="View the details"
      link={payload.link}
      footnote={undefined}
    />
  );
}

LeaveAutoWithdrawnEmail.PreviewProps = previewProps satisfies LeaveAutoWithdrawnPayload;

export default LeaveAutoWithdrawnEmail;
