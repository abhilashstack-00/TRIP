"use client";

import Link from "next/link";
import { useEffect } from "react";

/** When the page last reloaded itself to pick up a new version, so it never reloads in a loop. */
const RELOADED_AT = "kk-squad:reloaded-for-update";
const RELOAD_GAP_MS = 60_000;

/**
 * True when the page broke because it is an older version of the site than the server now has: a
 * page left open across an update asks for code files that the new version no longer has.
 */
function isOutOfDate(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === "ChunkLoadError" ||
    /load(ing)? (css )?chunk|dynamically imported module|importing a module script failed/i.test(error.message)
  );
}

/** Reloads the page unless it already did so in the last minute. */
function reloadOnce() {
  try {
    const last = Number(sessionStorage.getItem(RELOADED_AT) ?? 0);
    if (Date.now() - last < RELOAD_GAP_MS) return;
    sessionStorage.setItem(RELOADED_AT, String(Date.now()));
  } catch {
    return; // Without storage there is no way to stop a reload loop, so leave it to the Reload button.
  }
  window.location.reload();
}

/**
 * What a page shows instead of crashing. After an update it reloads itself to get the new version;
 * for anything else it shows what went wrong, so a screenshot is enough to fix it.
 */
export function CrashScreen({ error }: { error: unknown }) {
  const outOfDate = isOutOfDate(error);

  useEffect(() => {
    console.error(error);
    if (outOfDate) reloadOnce();
  }, [error, outOfDate]);

  const detail =
    error instanceof Error
      ? [error.message, (error as Error & { digest?: string }).digest].filter(Boolean).join(" · ")
      : String(error);

  return (
    <div className="notice err" role="alert">
      {outOfDate ? (
        <>KK Squad was just updated, so this page is getting the new version. If nothing happens, press Reload.</>
      ) : (
        <>
          Something on this page broke. Press Reload to try again. If it keeps happening, send a screenshot of
          this message.
          <p className="small">{detail}</p>
        </>
      )}
      <div className="opts">
        <button type="button" className="btn" onClick={() => window.location.reload()}>
          Reload
        </button>
        <Link href="/" className="ghost">
          Back to my trips
        </Link>
      </div>
    </div>
  );
}
