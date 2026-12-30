import { LeaveNotice, dayWord, leavePayloadSchema, previewProps, range, type LeavePayload } from "./leave-notice";

export const leaveCancelledPayloadSchema = leavePayloadSchema;

export function LeaveCancelledEmail(payload: LeavePayload) {
  return <LeaveNotice preview="Approved leave was cancelled" lines={[`${payload.employeeName} cancelled their approved leave on ${range(payload)} (${dayWord(payload.days)}).`]} action="View the details" link={payload.link} />;
}

LeaveCancelledEmail.PreviewProps = previewProps satisfies LeavePayload;

export default LeaveCancelledEmail;
