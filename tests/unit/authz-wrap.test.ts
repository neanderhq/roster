import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { DomainError } from "@/lib/errors";
import { policies } from "@/lib/authz/policies";
import type { Viewer } from "@/lib/authz/viewer";

let current: Viewer;
const revalidatePath = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/authz/viewer", () => ({ requireUser: async () => current }));

const { authorizedAction, authorizedRoute } = await import("@/lib/authz/wrap");

const viewer = (role: Viewer["role"]): Viewer => ({ userId: "u1", role, email: "u1@roster.test", name: "U One" });
const schema = z.object({ name: z.string().min(2, "Too short") });

beforeEach(() => {
  current = viewer("hr_admin");
  delete process.env.MAINTENANCE_MODE;
});

describe("authorizedAction", () => {
  it("runs the handler for an allowed viewer", async () => {
    const handler = vi.fn(async (_v: Viewer, input: { name: string }) => input.name.toUpperCase());
    const action = authorizedAction(policies.manageStaff, schema, handler);
    expect(await action({ name: "ana" })).toEqual({ ok: true, data: "ANA" });
  });

  it("drops every kept page after a change, and only then", async () => {
    revalidatePath.mockClear();
    await authorizedAction(policies.manageStaff, schema, async () => null, { reads: true })({ name: "ana" });
    await authorizedAction(policies.manageStaff, schema, async () => {
      throw new DomainError("STALE", "Changed");
    })({ name: "ana" });
    expect(revalidatePath).not.toHaveBeenCalled();
    await authorizedAction(policies.manageStaff, schema, async () => null)({ name: "ana" });
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith("/", "layout");
  });

  it("answers NOT_FOUND, without running the handler, for a viewer the policy refuses", async () => {
    const handler = vi.fn(async () => "never");
    const action = authorizedAction(policies.manageStaff, schema, handler);
    for (const role of ["employee", "manager"] as const) {
      current = viewer(role);
      expect(await action({ name: "ana" })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it("returns field errors for invalid input", async () => {
    const action = authorizedAction(policies.manageStaff, schema, async () => null);
    expect(await action({ name: "a" })).toMatchObject({ ok: false, code: "INVALID", fieldErrors: { name: ["Too short"] } });
  });

  it("maps domain errors, with their details, to a Result", async () => {
    const action = authorizedAction(policies.manageStaff, schema, async () => {
      throw new DomainError("STALE", "Changed", undefined, { current: { version: 3 } });
    });
    expect(await action({ name: "ana" })).toEqual({
      ok: false,
      code: "STALE",
      message: "Changed",
      fieldErrors: undefined,
      details: { current: { version: 3 } },
    });
  });

  it("does not leak unknown errors", async () => {
    const action = authorizedAction(policies.manageStaff, schema, async () => {
      throw new Error("secret detail");
    });
    expect(await action({ name: "ana" })).toEqual({ ok: false, code: "UNKNOWN", message: "Something went wrong" });
  });

  it("refuses writes in maintenance mode", async () => {
    process.env.MAINTENANCE_MODE = "1";
    const action = authorizedAction(policies.manageStaff, schema, async () => null);
    expect(await action({ name: "ana" })).toMatchObject({ ok: false, code: "MAINTENANCE" });
  });

  it("passes the policy its context", async () => {
    const action = authorizedAction(policies.viewLeave, z.object({ id: z.string() }), async () => "ok", {
      context: (_viewer: Viewer, input: { id: string }) => ({ relation: input.id === "u1" ? ("self" as const) : ("unrelated" as const) }),
    });
    current = viewer("employee");
    expect(await action({ id: "u1" })).toMatchObject({ ok: true });
    expect(await action({ id: "someone-else" })).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });
});

describe("authorizedRoute", () => {
  it("returns a bare 404 when the policy refuses, and the handler's response otherwise", async () => {
    const route = authorizedRoute(policies.viewAudit, async () => new Response("data"));
    current = viewer("manager");
    expect((await route(new Request("http://x"))).status).toBe(404);
    current = viewer("hr_admin");
    expect(await (await route(new Request("http://x"))).text()).toBe("data");
  });
});
