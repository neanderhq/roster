import "server-only";
import { GoogleAuth } from "google-auth-library";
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

const google = new GoogleAuth();

function unavailable() {
  return new PublisherSetupError("Publisher verification is temporarily unavailable. Try again in a moment.", 503);
}

async function firstPublisherEmail() {
  const address = process.env.NEANDER_AUTH_FIRST_PUBLISHER_URL;
  if (!address) throw new PublisherSetupError("Publish in Neander before setting up Roster.", 503);
  const url = URL.parse(address);
  const local = url?.protocol === "http:" && ["127.0.0.1", "host.docker.internal"].includes(url.hostname) && Boolean(managedAuth().emulator);
  if (!url || (!local && url.protocol !== "https:") || url.pathname !== "/cloud/auth/first-publisher" ||
      url.username || url.password || url.search || url.hash) throw unavailable();
  let response: Response;
  try {
    const token = local ? undefined : await (await google.getIdTokenClient(url.href)).idTokenProvider.fetchIdToken(url.href);
    response = await fetch(url, { method: "POST", headers: token ? { authorization: `Bearer ${token}` } : undefined,
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000) });
  } catch { throw unavailable(); }
  if (response.status === 409) throw new PublisherSetupError("The original publisher needs to verify their account in Neander.", 409);
  if (!response.ok) throw unavailable();
  const body = await response.json().catch(() => null);
  if (typeof body?.email !== "string") throw unavailable();
  return body.email as string;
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
