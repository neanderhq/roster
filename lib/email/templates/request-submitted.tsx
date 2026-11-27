import { LeaveNotice, dayWord, leavePayloadSchema, previewProps, range, type LeavePayload } from "./leave-notice";

export const requestSubmittedPayloadSchema = leavePayloadSchema;
export type RequestSubmittedPayload = LeavePayload;

export function RequestSubmittedEmail(payload: RequestSubmittedPayload) {
  return (
    <LeaveNotice
      preview="New leave request"
      lines={[`${payload.employeeName} asked for leave on ${range(payload)} (${dayWord(payload.days)}).`]}
      action="Review the request"
      link={payload.link}
      footnote={undefined}
    />
  );
}

RequestSubmittedEmail.PreviewProps = previewProps satisfies RequestSubmittedPayload;

export default RequestSubmittedEmail;
