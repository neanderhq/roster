import { notFound } from "next/navigation";
import { Gallery } from "./gallery";

export const metadata = { title: "UI gallery" };
// ENABLE_DEV_UI is read at request time, so the page must never be prerendered.
export const dynamic = "force-dynamic";

export default function DevUiPage() {
  if (process.env.NODE_ENV === "production" && process.env.ENABLE_DEV_UI !== "1") {
    notFound();
  }
  return <Gallery />;
}
