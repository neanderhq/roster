import { Button } from "@react-email/button";
import { Text } from "@react-email/text";
import { z } from "zod";
import { halfDayNote } from "@/lib/dates/format";
import { EmailLayout } from "./layout";

/**
 * The only fields any leave email carries: names, dates, a day count, a status and a link.
 * There is deliberately no field for the kind of leave, a request note, a decision note or a reason; the
 * schema strips anything else, so free text cannot reach an email.
 */
export const leavePayloadSchema = z.object({
  /** Whose leave this is. */
  employeeName: z.string().min(1).max(120),
  /** Who acted (approved, rejected, cancelled, recorded), when someone did. */
  actorName: z.string().min(1).max(120).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startsAtNoon: z.boolean().optional(),
  endsAtNoon: z.boolean().optional(),
  days: z.number().multipleOf(0.5).min(0).max(366),
  /** Built with appLink("/leave/<id>"). */
  link: z.string().min(1),
});

export type LeavePayload = z.infer<typeof leavePayloadSchema>;

export const range = (leave: Pick<LeavePayload, "startDate" | "endDate" | "startsAtNoon" | "endsAtNoon">) => {
  const note = halfDayNote(leave);
  return `${leave.startDate === leave.endDate ? leave.startDate : `${leave.startDate} to ${leave.endDate}`}${note ? `, ${note}` : ""}`;
};

export const dayWord = (days: number) => `${days} working day${days === 1 ? "" : "s"}`;

export function LeaveNotice({
  preview,
  lines,
  action,
  link,
  footnote,
}: {
  preview: string;
  lines: string[];
  action: string;
  link: string;
  footnote?: string;
}) {
  return (
    <EmailLayout preview={preview}>
      {lines.map((line) => (
        <Text key={line}>{line}</Text>
      ))}
      <Button
        href={link}
        style={{ backgroundColor: "#111827", color: "#ffffff", padding: "10px 16px", borderRadius: "6px", textDecoration: "none" }}
      >
        {action}
      </Button>
      {footnote ? <Text style={{ fontSize: "13px", color: "#6b7280" }}>{footnote}</Text> : null}
    </EmailLayout>
  );
}

export const previewProps = {
  employeeName: "Ana Silva",
  actorName: "Mia Okafor",
  startDate: "2027-03-01",
  endDate: "2027-03-05",
  days: 4,
  link: "https://roster.example.com/leave/example-request",
} satisfies LeavePayload;
