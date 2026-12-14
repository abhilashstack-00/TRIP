"use client";

import { CrashScreen } from "@/components/CrashScreen";
import "./globals.css";

/** Shown when even the site's outer frame fails. It replaces the whole document, so it brings its own. */
export default function GlobalError({ error }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <title>KK Squad</title>
        <main className="page">
          <CrashScreen error={error} />
        </main>
      </body>
    </html>
  );
}
