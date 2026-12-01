import { LeaveNotice, dayWord, leavePayloadSchema, previewProps, range, type LeavePayload } from "./leave-notice";

export const requestApprovedPayloadSchema = leavePayloadSchema;
export type RequestApprovedPayload = LeavePayload;

export function RequestApprovedEmail(payload: RequestApprovedPayload) {
  return (
    <LeaveNotice
      preview="Your leave was approved"
      lines={[`${payload.actorName ?? "Your approver"} approved your leave on ${range(payload)} (${dayWord(payload.days)}).`]}
      action="View your leave"
      link={payload.link}
      footnote={undefined}
    />
  );
}

RequestApprovedEmail.PreviewProps = previewProps satisfies RequestApprovedPayload;

export default RequestApprovedEmail;
