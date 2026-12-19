import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sendPublisherLink, verifyPublisher } from "@/lib/auth/publisher";

const { loadAdapter, verifyIdToken } = vi.hoisted(() => ({ loadAdapter: vi.fn(), verifyIdToken: vi.fn() }));
vi.mock("node:module", async (importOriginal) => ({
  ...await importOriginal<typeof import("node:module")>(),
  createRequire: () => loadAdapter,
}));
vi.mock("firebase-admin/app", () => ({ getApps: () => [{ name: "roster" }] }));
vi.mock("firebase-admin/auth", () => ({
  getAuth: () => ({ tenantManager: () => ({ authForTenant: () => ({ verifyIdToken }) }) }),
}));

const runtimeOrigin = "https://runtime.example.test";
const appOrigin = "https://roster.example.test";
const publisher = "owner@example.test";
const tenant = "fixture-tenant";
const fetchRequest = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", fetchRequest);
  vi.stubEnv("NEANDER_AUTH_FIRST_PUBLISHER_URL", `${runtimeOrigin}/cloud/auth/first-publisher`);
  vi.stubEnv("NEANDER_PUBLISHED_RUNTIME_URL", runtimeOrigin);
  vi.stubEnv("NEANDER_AUTH_CREDENTIAL_MODE", "app-pass");
  vi.stubEnv("NEANDER_PREVIEW_ACCOUNT_LINK_HELPER", undefined);
  vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", undefined);
  vi.stubEnv("NEANDER_AUTH_PROJECT_ID", "demo-roster-fixture");
  vi.stubEnv("NEANDER_AUTH_TENANT_ID", tenant);
  vi.stubEnv("NEANDER_AUTH_API_KEY", "roster-fixture-key");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("declares the shared credential mode for the publisher service in the release recipe", () => {
  const recipe = readFileSync(new URL("../../.neander/compose.yaml", import.meta.url), "utf8");
  expect(recipe).toMatch(/^ +\- \{service: web, name: NEANDER_AUTH_CREDENTIAL_MODE, required: false, source: provisioned, provider: IdentityPlatform\}$/m);
});

it("uses the mounted app-pass adapter and sends the sign-in link through the configured Firebase tenant", async () => {
  const requestFirstPublisher = vi.fn(async () => Response.json({ email: publisher }));
  loadAdapter.mockReturnValue({ requestFirstPublisher });
  fetchRequest.mockResolvedValueOnce(Response.json({}));

  await sendPublisherLink(publisher, appOrigin);

  expect(loadAdapter).toHaveBeenCalledExactlyOnceWith("/run/secrets/publisher.cjs");
  expect(requestFirstPublisher).toHaveBeenCalledExactlyOnceWith();
  expect(fetchRequest).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("/v1/accounts:sendOobCode?"),
    expect.objectContaining({ method: "POST", redirect: "error", body: expect.any(String) }));
  expect(JSON.parse(String(fetchRequest.mock.calls[0]?.[1]?.body))).toMatchObject({ email: publisher, tenantId: tenant });
});

it.each([undefined, "google-id-token", "unknown"])("refuses published credential mode %s", async (mode) => {
  vi.stubEnv("NEANDER_AUTH_CREDENTIAL_MODE", mode);
  vi.stubEnv("NEANDER_PREVIEW_ACCOUNT_LINK_HELPER", "/run/preview/owner.cjs");

  await expect(sendPublisherLink(publisher, appOrigin)).rejects.toMatchObject({ status: 503 });
  expect(loadAdapter).not.toHaveBeenCalled();
  expect(fetchRequest).not.toHaveBeenCalled();
});

it.each([
  "https://different.example.test/cloud/auth/first-publisher",
  `${runtimeOrigin}/cloud/auth/account-link`,
  `${runtimeOrigin}/cloud/auth/first-publisher?unexpected=1`,
])("rejects a publisher endpoint outside the runtime contract (%s)", async (address) => {
  vi.stubEnv("NEANDER_AUTH_FIRST_PUBLISHER_URL", address);

  await expect(sendPublisherLink(publisher, appOrigin)).rejects.toMatchObject({ status: 503 });
  expect(loadAdapter).not.toHaveBeenCalled();
  expect(fetchRequest).not.toHaveBeenCalled();
});

it("fails closed when the mounted publisher adapter is unavailable", async () => {
  loadAdapter.mockImplementation(() => { throw new Error("fixture mount missing"); });

  await expect(sendPublisherLink(publisher, appOrigin)).rejects.toMatchObject({ status: 503 });
  expect(fetchRequest).not.toHaveBeenCalled();
});

it("refuses an unverified published owner", async () => {
  loadAdapter.mockReturnValue({ requestFirstPublisher: async () => new Response(null, { status: 409 }) });

  await expect(verifyPublisher(publisher, "fixture-code")).rejects.toMatchObject({ status: 409 });
  expect(fetchRequest).not.toHaveBeenCalled();
});

it("uses only the verified Preview owner when the published endpoint is absent", async () => {
  vi.stubEnv("NEANDER_AUTH_FIRST_PUBLISHER_URL", undefined);
  vi.stubEnv("NEANDER_PREVIEW_ACCOUNT_LINK_HELPER", "/run/preview/owner.cjs");
  const requestPreviewOwner = vi.fn<() => Promise<string | null>>().mockResolvedValueOnce(publisher).mockResolvedValueOnce(null);
  loadAdapter.mockReturnValue({ requestPreviewOwner });
  fetchRequest.mockResolvedValueOnce(Response.json({}));

  await sendPublisherLink(publisher, appOrigin);
  await expect(sendPublisherLink(publisher, appOrigin)).rejects.toMatchObject({ status: 409 });
  expect(loadAdapter.mock.calls).toEqual([["/run/preview/owner.cjs"], ["/run/preview/owner.cjs"]]);
  expect(fetchRequest).toHaveBeenCalledTimes(1);
});

it.each([
  { email: publisher, email_verified: true, firebase: { tenant: "other-tenant" } },
  { email: publisher, email_verified: false, firebase: { tenant } },
])("refuses a Firebase sign-in without the verified publisher identity in this tenant", async (identity) => {
  loadAdapter.mockReturnValue({ requestFirstPublisher: async () => Response.json({ email: publisher }) });
  fetchRequest.mockResolvedValueOnce(Response.json({ idToken: "fixture-id-token" }));
  verifyIdToken.mockResolvedValueOnce(identity);

  await expect(verifyPublisher(publisher, "fixture-code")).rejects.toMatchObject({ status: 403 });
  expect(verifyIdToken).toHaveBeenCalledExactlyOnceWith("fixture-id-token", true);
});

it("preserves the loopback emulator flow with no deployed credential mode", async () => {
  vi.stubEnv("NEANDER_AUTH_FIRST_PUBLISHER_URL", "http://127.0.0.1:8081/cloud/auth/first-publisher");
  vi.stubEnv("NEANDER_AUTH_CREDENTIAL_MODE", undefined);
  vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099");
  fetchRequest.mockResolvedValueOnce(Response.json({ email: publisher })).mockResolvedValueOnce(Response.json({}));

  await sendPublisherLink(publisher, appOrigin);

  expect(loadAdapter).not.toHaveBeenCalled();
  expect(fetchRequest).toHaveBeenNthCalledWith(1, new URL("http://127.0.0.1:8081/cloud/auth/first-publisher"),
    expect.objectContaining({ method: "POST", redirect: "error" }));
});
