import { afterEach, expect, it, vi } from "vitest";
import { ResendSender, classifyStatus } from "../../lib/email/resend-sender";
import { SendError } from "../../lib/email/sender";

const message = { kind: "test", to: "hana@roster.test", subject: "Hi", html: "<p>Hi</p>", text: "Hi" };

afterEach(() => vi.unstubAllGlobals());

function mockFetch(status: number, body: unknown) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const sender = () => new ResendSender("re_test_key", "Roster <leave@mail.roster.test>");

it("sends the idempotency key as the Idempotency-Key header and returns the provider id", async () => {
  const fetchMock = mockFetch(200, { id: "msg_123" });
  await expect(sender().send(message, { idempotencyKey: "key-1" })).resolves.toEqual({ providerId: "msg_123" });
  const init = (fetchMock.mock.calls as unknown as Array<[string, RequestInit]>)[0]![1];
  expect(new Headers(init.headers).get("Idempotency-Key")).toBe("key-1");
});

it.each([429, 500, 503])("treats %i as retryable", async (status) => {
  mockFetch(status, { statusCode: status, name: "application_error", message: "try later" });
  await expect(sender().send(message, { idempotencyKey: "k" })).rejects.toMatchObject({ kind: "retryable" });
});

it("treats 422 as permanent", async () => {
  mockFetch(422, { statusCode: 422, name: "validation_error", message: "invalid to address" });
  const error = await sender().send(message, { idempotencyKey: "k" }).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(SendError);
  expect(error).toMatchObject({ kind: "permanent" });
});

it("treats a network failure as retryable", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
  await expect(sender().send(message, { idempotencyKey: "k" })).rejects.toMatchObject({ kind: "retryable" });
});

it("classifies statuses", () => {
  expect(classifyStatus(null)).toBe("retryable");
  expect(classifyStatus(429)).toBe("retryable");
  expect(classifyStatus(400)).toBe("permanent");
  expect(classifyStatus(404)).toBe("permanent");
});
