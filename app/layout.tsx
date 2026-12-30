import "sonner/dist/styles.css";
import "./style.css";
import "@/components/house/motion.css";
import "@/components/house/loader.css";
import "@/components/house/actions-and-data.css";
import "@/components/house/standard.css";
import type { ReactNode } from "react";
import localFont from "next/font/local";
import { headers } from "next/headers";
import { connection } from "next/server";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { themeScript } from "@/components/house/theme";
import project from "../project.json";

// Inter, served by the app itself under its own name so the shared styles find it.
const inter = localFont({ src: "./fonts/InterVariable.woff2", weight: "100 900", display: "swap", declarations: [{ prop: "font-family", value: "Inter" }] });

export const metadata = {
  // The browser tab: "Page title · App name". Every page names itself; tests/unit/titles.test.ts checks that.
  title: { template: `%s · ${project.name}`, default: project.name },
  // The mark from the side panel. /favicon.ico is there too, for browsers that ask without reading this.
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml", sizes: "any" },
      ...[16, 32, 48].map((size) => ({ url: `/icon-${size}.png`, type: "image/png", sizes: `${size}x${size}` })),
    ],
    apple: [{ url: "/apple-touch-icon.png", type: "image/png", sizes: "180x180" }],
  },
};

export default async function Layout({ children }: { children: ReactNode }) {
  // The CSP nonce is generated per request, so every page must render per request.
  await connection();
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" className={inter.className} suppressHydrationWarning>
      <head>
        {/* Light or dark is set before the first paint. */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <TooltipProvider>{children}</TooltipProvider>
        <Toaster />
      </body>
    </html>
  );
}
