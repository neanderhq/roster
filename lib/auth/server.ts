import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { admin } from "better-auth/plugins";
import { db } from "../db/client";
import * as schema from "../db/schema";
import { getEnv, requireAppUrl, requireAuthSecret } from "../env";
import { ac, roles } from "./permissions";
import { afterPasswordChange, RESET_LINK_SECONDS, sendResetPasswordEmail } from "./recovery";

function build() {
  const appUrl = requireAppUrl();
  return betterAuth({
    database: drizzleAdapter(db(), { provider: "pg", schema }),
    baseURL: appUrl,
    secret: requireAuthSecret(),
    trustedOrigins: [appUrl],
    emailAndPassword: {
      enabled: true,
      // Accounts exist only through invitations or the bootstrap script.
      disableSignUp: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: RESET_LINK_SECONDS,
      sendResetPassword: sendResetPasswordEmail,
      onPasswordReset: async ({ user }) => afterPasswordChange(user),
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      // Every request re-reads the session so a ban or deactivation takes effect at once.
      cookieCache: { enabled: false },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/request-password-reset": { window: 3600, max: 3 },
      },
    },
    advanced: {
      ipAddress: { ipAddressHeaders: ["x-forwarded-for"] },
      // Secure cookies need https. A production build served from a local http address (the
      // container run on a laptop) would otherwise lose its session cookie in Safari.
      useSecureCookies: getEnv().NODE_ENV === "production" && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(getEnv().APP_URL ?? ""),
    },
    user: {
      changeEmail: { enabled: false },
      deleteUser: { enabled: false },
    },
    plugins: [
      admin({ ac, roles, defaultRole: "employee", adminRoles: ["hr_admin"] }),
      // Must stay last so server actions can set cookies.
      nextCookies(),
    ],
  });
}

type Auth = ReturnType<typeof build>;

const globalForAuth = globalThis as typeof globalThis & { rosterAuth?: Auth };

/** Built on first use so that nothing runs at import time (the container smoke test has no env). */
export function getAuth(): Auth {
  return (globalForAuth.rosterAuth ??= build());
}

/** Test hook: forget the instance after the environment or database changed. */
export function resetAuth(): void {
  delete globalForAuth.rosterAuth;
}
