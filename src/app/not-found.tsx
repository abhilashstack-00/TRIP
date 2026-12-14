import Link from "next/link";
import { TopBar } from "@/components/TopBar";

/** Shown for any address that isn't a page, in the app's own look (Next.js's default follows the phone's dark mode). */
export default function NotFound() {
  return (
    <>
      <TopBar title="Nothing here" meta="This address isn't a page in KK Squad." />
      <main className="page">
        <div className="panel">
          <h2 style={{ fontSize: 20 }}>Check the link</h2>
          <p className="sub">If a friend sent it, ask them to copy it again from the trip room.</p>
          <Link href="/" className="ghost">
            Go to your trips
          </Link>
        </div>
      </main>
    </>
  );
}
