"use client";

import { PRODUCT_NAME } from "@/components/app/brand";

/** Shown when not even the frame of the app could be drawn, so it brings its own document and needs no styles. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body>
        <title>{`Something went wrong · ${PRODUCT_NAME}`}</title>
        <main>
          <h1>Something went wrong</h1>
          <p>The page could not be loaded.</p>
          <button type="button" onClick={reset}>Try again</button>
        </main>
      </body>
    </html>
  );
}
