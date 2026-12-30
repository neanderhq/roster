import { LeaveNotice, dayWord, leavePayloadSchema, previewProps, range, type LeavePayload } from "./leave-notice";

export const requestWithdrawnPayloadSchema = leavePayloadSchema;

export function RequestWithdrawnEmail(payload: LeavePayload) {
  return <LeaveNotice preview="A leave request was withdrawn" lines={[`${payload.employeeName} withdrew the leave request for ${range(payload)} (${dayWord(payload.days)}). There is nothing left to decide.`]} action="View the details" link={payload.link} />;
}

RequestWithdrawnEmail.PreviewProps = previewProps satisfies LeavePayload;

export default RequestWithdrawnEmail;
