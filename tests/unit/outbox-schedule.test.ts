import { afterEach, expect, it, vi } from "vitest";
import type { SchedulerClient } from "@aws-sdk/client-scheduler";
import { ensureOutboxSchedule } from "../../lib/email/schedule";
import { resetEnvCache } from "../../lib/env";
afterEach(() => { vi.unstubAllEnvs(); resetEnvCache(); });
function configure() {
  for (const [key, value] of Object.entries({ EMAIL_TRANSPORT: "ses", AWS_REGION: "us-east-1", APP_URL: "https://roster.example.test", AWS_SCHEDULER_GROUP: "assigned-group", AWS_SCHEDULER_EXECUTION_ROLE_ARN: "assigned-role", ROSTER_OUTBOX_FUNCTION_ARN: "assigned-function", JOBS_SECRET: "x".repeat(32) })) vi.stubEnv(key, value);
  resetEnvCache();
}
it("creates a runtime-scoped schedule carrying only the callback credential", async () => {
  configure();
  const send = vi.fn().mockRejectedValueOnce({ name: "ResourceNotFoundException" }).mockResolvedValueOnce({});
  await ensureOutboxSchedule({ send } as unknown as SchedulerClient);
  const input = send.mock.calls[1][0].input;
  expect(input).toMatchObject({ Name: "roster-outbox", GroupName: "assigned-group", ScheduleExpression: "rate(5 minutes)", Target: { Arn: "assigned-function", RoleArn: "assigned-role" } });
  expect(JSON.parse(input.Target.Input)).toEqual({ jobsSecret: "x".repeat(32) });
});
it("updates an existing schedule after credential/function rotation", async () => {
  configure(); const send = vi.fn().mockResolvedValue({});
  await ensureOutboxSchedule({ send } as unknown as SchedulerClient);
  expect(send.mock.calls[1][0].constructor.name).toBe("UpdateScheduleCommand");
});
it("does not create unreachable loopback callbacks", async () => {
  configure(); vi.stubEnv("APP_URL", "http://localhost:3000"); resetEnvCache();
  const send = vi.fn(); await ensureOutboxSchedule({ send } as unknown as SchedulerClient); expect(send).not.toHaveBeenCalled();
});
it("fails on unprovisioned managed bindings and unexpected provider errors", async () => {
  configure(); vi.stubEnv("AWS_SCHEDULER_GROUP", ""); resetEnvCache();
  await expect(ensureOutboxSchedule()).rejects.toThrow(/bindings/);
  configure(); const send = vi.fn().mockRejectedValue({ name: "AccessDeniedException" });
  await expect(ensureOutboxSchedule({ send } as unknown as SchedulerClient)).rejects.toMatchObject({ name: "AccessDeniedException" });
});
