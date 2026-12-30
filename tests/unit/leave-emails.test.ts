import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetEnvCache } from "../../lib/env";
import { renderEmail } from "../../lib/email/render";
import { registry, type EmailKind } from "../../lib/email/templates/registry";

const KINDS = [
  "request_submitted",
  "request_changed",
  "request_approved",
  "request_rejected",
  "leave_cancelled_by_hr",
  "leave_recorded",
  "leave_auto_withdrawn",
  "request_withdrawn",
  "request_reminder",
  "leave_cancelled",
] as const satisfies readonly EmailKind[];

const payload = {
  employeeName: "Ana Silva",
  actorName: "Mia Okafor",
  startDate: "2027-03-01",
  endDate: "2027-03-05",
  days: 4,
  link: "https://roster.example.com/leave/abc",
};

beforeEach(() => {
  process.env.APP_URL = "https://roster.example.com";
  resetEnvCache();
});
afterEach(() => {
  delete process.env.APP_URL;
  resetEnvCache();
});

describe("leave emails", () => {
  for (const kind of KINDS) {
    it(`${kind} renders names, dates, days and a link, with no tracking pixel`, async () => {
      const { subject, html, text } = await renderEmail(kind, payload);
      expect(subject.length).toBeGreaterThan(0);
      for (const output of [html, text]) {
        expect(output).toContain("2027-03-01");
        expect(output).toContain("4 working days");
      }
      expect(html).toContain('href="https://roster.example.com/leave/abc"');
      expect(html).not.toMatch(/<img/i);
    });

    it(`${kind} drops note text even when a caller passes it`, async () => {
      const dirty = { ...payload, note: "SECRET-NOTE-123", decisionNote: "SECRET-NOTE-123", reason: "SECRET-NOTE-123" };
      const parsed = registry[kind].payloadSchema.parse(dirty);
      expect(JSON.stringify(parsed)).not.toContain("SECRET-NOTE");
      const { html, text, subject } = await renderEmail(kind, dirty);
      for (const output of [html, text, subject]) expect(output).not.toContain("SECRET-NOTE");
    });
  }

  it("says which half of a day it is about, and never which kind of leave", async () => {
    const { text } = await renderEmail("request_submitted", { ...payload, endDate: payload.startDate, days: 0.5, startsAtNoon: true, kind: "sick" } as typeof payload);
    expect(text).toContain("2027-03-01, afternoon (0.5 working days)");
    expect(text.toLowerCase()).not.toContain("sick");
  });

  it("rejection and HR cancellation point to Roster for the reason", async () => {
    for (const kind of ["request_rejected", "leave_cancelled_by_hr"] as const) {
      expect((await renderEmail(kind, payload)).text).toContain("The reason is available in Neander Employee Directory & Leave");
    }
  });
});
