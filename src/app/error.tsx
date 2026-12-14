"use client";

import { CrashScreen } from "@/components/CrashScreen";

/** Shown in place of any page that fails while it renders. */
export default function PageError({ error }: { error: unknown; retry: () => void }) {
  return (
    <main className="page">
      <CrashScreen error={error} />
    </main>
  );
}
