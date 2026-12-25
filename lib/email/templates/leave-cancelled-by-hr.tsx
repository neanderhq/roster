import { LeaveNotice, dayWord, leavePayloadSchema, previewProps, range, type LeavePayload } from "./leave-notice";

export const leaveCancelledByHrPayloadSchema = leavePayloadSchema;
export type LeaveCancelledByHrPayload = LeavePayload;

export function LeaveCancelledByHrEmail(payload: LeaveCancelledByHrPayload) {
  return (
    <LeaveNotice
      preview="Approved leave was cancelled"
      lines={[`HR cancelled the approved leave of ${payload.employeeName} on ${range(payload)} (${dayWord(payload.days)}).`]}
      action="View the details"
      link={payload.link}
      footnote={"The reason is available in Neander Employee Directory & Leave."}
    />
  );
}

LeaveCancelledByHrEmail.PreviewProps = previewProps satisfies LeaveCancelledByHrPayload;

export default LeaveCancelledByHrEmail;
