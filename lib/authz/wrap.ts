import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getEnv } from "../env";
import { DomainError, toFailure, type Result } from "../errors";
import { logger } from "../logger";
import type { Policy } from "./policies";
import { requireUser, type Viewer } from "./viewer";

export const POLICY_SYMBOL = Symbol.for("roster.policy");

type Tagged = { [POLICY_SYMBOL]?: string };

/** The policy name a wrapped action or route carries, or undefined for an unwrapped function. */
export function policyOf(fn: unknown): string | undefined {
  return typeof fn === "function" ? (fn as Tagged)[POLICY_SYMBOL] : undefined;
}

function tag<F extends (...args: never[]) => unknown>(fn: F, name: string): F {
  Object.defineProperty(fn, POLICY_SYMBOL, { value: name, enumerable: false });
  return fn;
}

const NOT_FOUND = { ok: false, code: "NOT_FOUND", message: "Not found" } as const;

function validationFailure(error: z.ZodError): Extract<Result<never>, { ok: false }> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) (fieldErrors[String(issue.path[0] ?? "form")] ??= []).push(issue.message);
  return { ok: false, code: "INVALID", message: "Check the highlighted fields", fieldErrors };
}

type ContextFor<C> = [C] extends [void]
  ? { context?: undefined }
  : { context: (viewer: Viewer, input: never) => C | Promise<C> };

/**
 * Wraps a Server Action: maintenance check, signed-in user, Zod parse, policy, handler,
 * error mapping. A failed policy is indistinguishable from a missing record (NOT_FOUND).
 * `context` supplies the policy's data (for example the relationship to the target person).
 *
 * Every page the browser keeps in memory is dropped after a change, so no page, count or version number
 * is shown as it was before. An action that only looks something up says `reads`.
 */
export function authorizedAction<I, O, C = void>(
  policy: Policy<C>,
  schema: z.ZodType<I, unknown>,
  handler: (viewer: Viewer, input: I) => Promise<O>,
  options?: ContextFor<C> & { reads?: true },
): (raw: unknown) => Promise<Result<O>> {
  const action = async (raw: unknown): Promise<Result<O>> => {
    if (getEnv().MAINTENANCE_MODE === "1") {
      return { ok: false, code: "MAINTENANCE", message: "Neander Employee Directory & Leave is read-only for maintenance. Try again later." };
    }
    const viewer = await requireUser();
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return validationFailure(parsed.error);
    try {
      const context = options?.context ? await (options.context as (v: Viewer, i: I) => C | Promise<C>)(viewer, parsed.data) : (undefined as C);
      if (!policy.check(viewer, context)) return NOT_FOUND;
      const data = await handler(viewer, parsed.data);
      if (!options?.reads) revalidatePath("/", "layout");
      return { ok: true, data };
    } catch (error) {
      if (error instanceof DomainError) {
        return { ok: false, code: error.code, message: error.message, fieldErrors: error.fieldErrors, details: error.details };
      }
      const failure = toFailure(error);
      if (failure.code === "UNKNOWN") logger.error("action.failed", { policy: policy.name, reason: error instanceof Error ? error.name : "unknown" });
      return failure;
    }
  };
  return tag(action, policy.name);
}

/** Same checks for route handlers. A failed check is a bare 404. */
export function authorizedRoute<C = void>(
  policy: Policy<C>,
  handler: (viewer: Viewer, request: Request) => Promise<Response>,
  options?: ContextFor<C>,
): (request: Request) => Promise<Response> {
  const route = async (request: Request): Promise<Response> => {
    if (getEnv().MAINTENANCE_MODE === "1") {
      return Response.json({ error: "maintenance" }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    const viewer = await requireUser();
    const context = options?.context ? await (options.context as (v: Viewer, r: Request) => C | Promise<C>)(viewer, request) : (undefined as C);
    if (!policy.check(viewer, context)) return new Response(null, { status: 404 });
    return handler(viewer, request);
  };
  return tag(route, policy.name);
}
