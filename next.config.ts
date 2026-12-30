import type { NextConfig } from "next";

const isProduction = process.env.NODE_ENV === "production";

// Server Actions compare Origin with the request host. Behind the proxy that forwards
// the public host this needs no entry; when APP_URL is known at build time its host is
// listed explicitly as well.
const appHost = (() => {
  try {
    return process.env.APP_URL ? new URL(process.env.APP_URL).host : undefined;
  } catch {
    return undefined;
  }
})();

const baseHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ...(isProduction ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] : []),
];

const config: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: process.cwd(),
  // The managed runtime patches the native SDK before the server starts.
  serverExternalPackages: ["@aws-sdk/client-scheduler"],
  experimental: {
    // A page visited in the last minutes shows at once; components/app/view.tsx refreshes it behind.
    staleTimes: { dynamic: 300 },
    serverActions: {
      bodySizeLimit: "1mb",
      ...(appHost ? { allowedOrigins: [appHost] } : {}),
    },
  },
  // Addresses that only lead to the profile.
  async redirects() {
    return ["/settings", "/account"].map((source) => ({ source, destination: "/settings/profile", permanent: false }));
  },
  async headers() {
    return [
      { source: "/:path*", headers: baseHeaders },
      // Links on these pages carry secrets in the URL, so never leak them in a Referer header.
      {
        source: "/invite/:path*",
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      },
      {
        source: "/reset-password",
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      },
    ];
  },
};

export default config;
