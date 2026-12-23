import { LeaveNotice, dayWord, leavePayloadSchema, previewProps, range, type LeavePayload } from "./leave-notice";

export const requestRejectedPayloadSchema = leavePayloadSchema;
export type RequestRejectedPayload = LeavePayload;

export function RequestRejectedEmail(payload: RequestRejectedPayload) {
  return (
    <LeaveNotice
      preview="Your leave was not approved"
      lines={[`${payload.actorName ?? "Your approver"} did not approve your leave on ${range(payload)} (${dayWord(payload.days)}).`]}
      action="View your leave"
      link={payload.link}
      footnote={"The reason is available in Neander Employee Directory & Leave."}
    />
  );
}

RequestRejectedEmail.PreviewProps = previewProps satisfies RequestRejectedPayload;

export default RequestRejectedEmail;
