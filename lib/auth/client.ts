"use client";
import { adminClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { ac, roles } from "./permissions";

/** Auth forms always go through this client so the rate limits apply. */
export const authClient = createAuthClient({
  plugins: [adminClient({ ac, roles })],
});
