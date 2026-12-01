import type { ReactElement } from "react";
import type { z } from "zod";
import { TestEmail, testPayloadSchema } from "./test-email";

type TemplateDefinition<Schema extends z.ZodType> = {
  payloadSchema: Schema;
  subject: (payload: z.infer<Schema>) => string;
  component: (payload: z.infer<Schema>) => ReactElement;
};

function define<Schema extends z.ZodType>(definition: TemplateDefinition<Schema>) {
  return definition;
}

/** Phases 3 and 7 add their kinds here. */
export const registry = {
  test: define({
    payloadSchema: testPayloadSchema,
    subject: () => "Roster test email",
    component: (payload) => TestEmail(payload),
  }),
};

export type EmailKind = keyof typeof registry;

export function isEmailKind(kind: string): kind is EmailKind {
  return Object.hasOwn(registry, kind);
}
