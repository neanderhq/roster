import "server-only";
import { createRequire } from "node:module";
import { isAbsolute } from "node:path";
import { applicationDefault, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
export class PublisherSetupError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function managedAuth() {
  const projectId = process.env.NEANDER_AUTH_PROJECT_ID;
  const tenantId = process.env.NEANDER_AUTH_TENANT_ID;
  const apiKey = process.env.NEANDER_AUTH_API_KEY;
  if (!projectId || !tenantId || !apiKey) throw unavailable();
  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (emulator && (!projectId.startsWith("demo-roster-") || apiKey !== "roster-fixture-key" ||
      !/^(127\.0\.0\.1|host\.docker\.internal):\d+$/.test(emulator))) {
    throw unavailable();
  }
  const app = getApps().find(item => item.name === "roster")
    ?? initializeApp({ projectId, credential: applicationDefault() }, "roster");
  const auth = getAuth(app).tenantManager().authForTenant(tenantId);
  const host = "identitytoolkit.googleapis.com";
  const root = emulator ? `http://${emulator}/${host}` : `https://${host}`;
  return { emulator, tenantId, auth, apiKey, root };
}

// The platform mounts these adapters after building the standalone server.
const requireAdapter = createRequire(`${process.cwd()}/package.json`);
const firstPublisherPath = "/cloud/auth/first-publisher";

function unavailable() {
  return new PublisherSetupError("Publisher verification is temporarily unavailable. Try again in a moment.", 503);
}

async function firstPublisherEmail() {
  const address = process.env.NEANDER_AUTH_FIRST_PUBLISHER_URL;
  if (!address) {
    const helper = process.env.NEANDER_PREVIEW_ACCOUNT_LINK_HELPER;
    if (!helper) throw new PublisherSetupError("Publish in Neander before setting up Neander Employee Directory & Leave.", 503);
    if (!isAbsolute(helper)) throw unavailable();
    let owner: unknown;
    try {
      const adapter = requireAdapter(helper) as { requestPreviewOwner(): Promise<unknown> };
      owner = await adapter.requestPreviewOwner();
    } catch { throw unavailable(); }
    if (owner === null) throw unverifiedPublisher();
    return publisherEmail(owner);
  }

  const url = URL.parse(address);
  if (!url || url.pathname !== firstPublisherPath || url.username || url.password || url.search || url.hash) {
    throw unavailable();
  }
  const mode = process.env.NEANDER_AUTH_CREDENTIAL_MODE;
  const local = mode === undefined && url.protocol === "http:" &&
    ["127.0.0.1", "host.docker.internal"].includes(url.hostname) && Boolean(managedAuth().emulator);
  if (!local) {
    const origin = URL.parse(process.env.NEANDER_PUBLISHED_RUNTIME_URL ?? "");
    if (mode !== "app-pass" || origin?.protocol !== "https:" || origin.href !== `${origin.origin}/` ||
        url.href !== new URL(firstPublisherPath, origin).href) throw unavailable();
  }

  let response: Response;
  try {
    if (local) {
      response = await fetch(url, { method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000) });
    } else {
      const adapter = requireAdapter("/run/secrets/publisher.cjs") as { requestFirstPublisher(): Promise<Response> };
      response = await adapter.requestFirstPublisher();
    }
  } catch { throw unavailable(); }
  if (response.status === 409) throw unverifiedPublisher();
  if (!response.ok) throw unavailable();
  const body = await response.json().catch(() => null);
  return publisherEmail(body?.email);
}

function unverifiedPublisher() {
  return new PublisherSetupError("The original publisher needs to verify their account in Neander.", 409);
}

function publisherEmail(email: unknown) {
  if (typeof email !== "string" || !email.trim()) throw unavailable();
  return email;
}

async function providerRequest(action: string, body: Record<string, unknown>) {
  const { root, apiKey, tenantId } = managedAuth();
  const response = await fetch(`${root}/v1/accounts:${action}?key=${encodeURIComponent(apiKey)}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...body, tenantId }), redirect: "error", cache: "no-store",
    signal: AbortSignal.timeout(8000),
  }).catch(() => { throw unavailable(); });
  if (response.status >= 500) throw unavailable();
  return response;
}

export async function sendPublisherLink(email: string, origin: string) {
  if (email !== await firstPublisherEmail()) return;
  const sent = await providerRequest("sendOobCode", {
    email, requestType: "EMAIL_SIGNIN", continueUrl: new URL("/setup", origin).href, canHandleCodeInApp: true,
  });
  if (!sent.ok) throw unavailable();
}

export async function verifyPublisher(email: string, code: string) {
  const publisherMismatch = () => new PublisherSetupError("Use the email address you published with in Neander.", 403);
  if (email !== await firstPublisherEmail()) throw publisherMismatch();
  const signedIn = await providerRequest("signInWithEmailLink", { email, oobCode: code });
  if (!signedIn.ok) throw new PublisherSetupError("This sign-in link is invalid or expired. Request a new link.", 401);
  const body = await signedIn.json().catch(() => null);
  if (typeof body?.idToken !== "string") throw unavailable();
  const { auth, tenantId } = managedAuth();
  const token = await auth.verifyIdToken(body.idToken, true).catch(() => { throw unavailable(); });
  if (token.email?.toLowerCase() !== email || !token.email_verified || token.firebase.tenant !== tenantId) {
    throw publisherMismatch();
  }
}
