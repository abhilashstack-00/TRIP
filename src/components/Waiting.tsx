"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

/** How long to wait before offering a way out of a page that is still loading. */
const SLOW_MS = 12_000;

/**
 * What a page shows while it waits for the signed-in person or its data. A known problem shows at
 * once; if nothing has arrived after a few seconds the page offers Try again and Sign out instead
 * of saying "Loading…" for ever.
 */
export function Waiting({ problem, label = "Loading…" }: { problem?: string | null; label?: string }) {
  const router = useRouter();
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);

  if (!problem && !slow) return <p className="hint">{label}</p>;

  async function signOut() {
    await supabase().auth.signOut();
    router.push("/login");
  }

  return (
    <div className="notice err" role="alert">
      {problem ?? "This is taking longer than it should."} Check your internet connection, then try again.
      <div className="opts">
        <button type="button" className="btn" onClick={() => window.location.reload()}>
          Try again
        </button>
        <button type="button" className="ghost" onClick={signOut}>
          Sign out
        </button>
      </div>
    </div>
  );
}
