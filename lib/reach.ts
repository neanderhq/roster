import type { Result } from "./errors";

let changed = 0;
/** When something was last saved here. A page seen before that is out of date. */
export const lastChange = () => changed;

const NO_ANSWER = "No answer from the server. Check your connection and try again.";

/** A lost connection rejects the call instead of answering it. Turn that into a failure the form can show. */
export async function reach<T>(call: Promise<Result<T>>): Promise<Result<T>> {
  try {
    const result = await call;
    if (result.ok) changed = Date.now();
    return result;
  } catch (error) {
    // Redirects and missing pages also arrive as errors; Next.js handles those itself.
    if (typeof error === "object" && error !== null && "digest" in error && String(error.digest).startsWith("NEXT_")) throw error;
    return { ok: false, code: "UNKNOWN", message: NO_ANSWER };
  }
}

/** The same for sign-in and password calls, which answer with `{ error }`. A status of 0 means no answer. */
export async function reachAuth<T extends { error: { status: number } | null }>(call: Promise<T>): Promise<T | { data: null; error: { status: 0 } }> {
  try {
    return await call;
  } catch {
    return { data: null, error: { status: 0 } };
  }
}

export const authMessage = (status: number, other: string) =>
  status === 429 ? "Too many attempts. Try again in a minute." : status === 0 ? NO_ANSWER : other;
