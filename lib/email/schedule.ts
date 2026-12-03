import "server-only";
import { CreateScheduleCommand, GetScheduleCommand, SchedulerClient, UpdateScheduleCommand } from "@aws-sdk/client-scheduler";
import { emailTransport, getEnv, requireJobsSecret } from "../env";

type Client = Pick<SchedulerClient, "send">;
/** Each preview/published runtime has its own provisioned group and handler. */
export async function ensureOutboxSchedule(client?: Client): Promise<void> {
  if (emailTransport() !== "ses") return;
  const env = getEnv();
  // AWS functions cannot reach the desktop loopback. Published HTTPS origins are required.
  if (!env.APP_URL?.startsWith("https://")) return;
  const { AWS_REGION, AWS_SCHEDULER_GROUP, AWS_SCHEDULER_EXECUTION_ROLE_ARN, ROSTER_OUTBOX_FUNCTION_ARN } = env;
  if (!AWS_REGION || !AWS_SCHEDULER_GROUP || !AWS_SCHEDULER_EXECUTION_ROLE_ARN || !ROSTER_OUTBOX_FUNCTION_ARN) {
    throw new Error("Managed outbox scheduling bindings are not configured");
  }
  const sdk = client ?? new SchedulerClient({ region: AWS_REGION });
  const schedule = {
    Name: "roster-outbox", GroupName: AWS_SCHEDULER_GROUP,
    ScheduleExpression: "rate(5 minutes)", FlexibleTimeWindow: { Mode: "OFF" as const }, State: "ENABLED" as const,
    Target: { Arn: ROSTER_OUTBOX_FUNCTION_ARN, RoleArn: AWS_SCHEDULER_EXECUTION_ROLE_ARN,
      // Private runtime schedule data: never source, template metadata, browser state or logs.
      Input: JSON.stringify({ jobsSecret: requireJobsSecret() }),
      RetryPolicy: { MaximumRetryAttempts: 2, MaximumEventAgeInSeconds: 300 },
    },
  };
  try {
    await sdk.send(new GetScheduleCommand({ Name: schedule.Name, GroupName: schedule.GroupName }));
  } catch (error) {
    if ((error as { name?: string }).name !== "ResourceNotFoundException") throw error;
    try { await sdk.send(new CreateScheduleCommand(schedule)); return; }
    catch (createError) { if ((createError as { name?: string }).name !== "ConflictException") throw createError; }
  }
  await sdk.send(new UpdateScheduleCommand(schedule));
}
