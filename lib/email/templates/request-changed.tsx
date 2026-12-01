import { LeaveNotice, dayWord, leavePayloadSchema, previewProps, range, type LeavePayload } from "./leave-notice";

export const requestChangedPayloadSchema = leavePayloadSchema;
export type RequestChangedPayload = LeavePayload;

export function RequestChangedEmail(payload: RequestChangedPayload) {
  return (
    <LeaveNotice
      preview="A leave request changed"
      lines={[`The leave request from ${payload.employeeName} now covers ${range(payload)} (${dayWord(payload.days)}).`, "It is waiting for your decision."]}
      action="Review the request"
      link={payload.link}
      footnote={undefined}
    />
  );
}

RequestChangedEmail.PreviewProps = previewProps satisfies RequestChangedPayload;

export default RequestChangedEmail;
