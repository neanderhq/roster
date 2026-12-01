import { createHash, randomBytes } from "node:crypto";

/** 32 random bytes, base64url. Only the hash is stored; the token travels in one link. */
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
