import Link from "next/link";
import type { ReactNode } from "react";

/** The header with the KK Squad name used on every page. */
export function TopBar({ title, meta, aside }: { title: ReactNode; meta?: ReactNode; aside?: ReactNode }) {
  return (
    <header className="top">
      <div className="row">
        <div>
          <Link href="/" className="brand">
            KK Squad
          </Link>
          <h1>{title}</h1>
          {meta ? <div className="meta">{meta}</div> : null}
        </div>
        {aside ? <div>{aside}</div> : null}
      </div>
    </header>
  );
}
