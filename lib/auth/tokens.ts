import { createHash, createHmac, randomBytes } from "node:crypto";

/** 32 random bytes, base64url. Only the hash is stored; the token travels in one link. */
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * The token of an invitation, worked out from its id and the app's secret, so HR can be given the link
 * again while the database still holds only the hash. Without a secret (scripts) it is a random one.
 */
export function invitationToken(invitationId: string, secret: string | undefined): string {
  return secret ? createHmac("sha256", secret).update(`invitation:${invitationId}`).digest("base64url") : newToken();
}
