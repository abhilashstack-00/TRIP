import Link from "next/link";
import { CaptainPicture } from "@/components/Captain";
import { TopBar } from "@/components/TopBar";

/** Shown for any address that isn't a page, in the app's own look (Next.js's default follows the phone's dark mode). */
export default function NotFound() {
  return (
    <>
      <TopBar title="Nothing here" meta="This address isn't a page in KK Squad." />
      <main className="page">
        <CaptainPicture />
        <div className="panel">
          <h2 style={{ fontSize: 20 }}>The whole gang is out looking for this page</h2>
          <p className="sub" style={{ margin: "8px 0 14px" }}>
            Check the link. If a friend sent it, ask them to copy it again from the trip room.
          </p>
          <Link href="/" className="ghost">
            Go to your trips
          </Link>
        </div>
      </main>
    </>
  );
}
