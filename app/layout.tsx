import "./style.css";
import "./family-controls.css";
import type { ReactNode } from "react";
import { connection } from "next/server";
import localFont from "next/font/local";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import project from "../project.json";

// Inter variable font, SIL Open Font License 1.1 (see app/fonts/OFL.txt).
const inter = localFont({
  src: "./fonts/InterVariable.woff2",
  variable: "--font-inter",
  weight: "100 900",
  display: "swap",
});

export const metadata = { title: project.name };

export default async function Layout({ children }: { children: ReactNode }) {
  // The CSP nonce is generated per request, so every page must render per request.
  await connection();
  return (
    <html lang="en" className={inter.variable}>
      <body>
        <TooltipProvider>{children}</TooltipProvider>
        <Toaster />
      </body>
    </html>
  );
}
