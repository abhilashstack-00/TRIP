import { Suspense } from "react";
import { TopBar } from "@/components/TopBar";
import { HomeContent } from "./HomeContent";

export default function Home() {
  return (
    <>
      <TopBar
        title="Plan the trip, not the group chat"
        meta="One room per trip for your gang: chat, drop in places from reels or tips, vote on a shortlist and keep everyone under the budget. Trips inside India only."
      />
      <main className="page">
        <Suspense fallback={<p className="hint">Loading…</p>}>
          <HomeContent />
        </Suspense>
      </main>
    </>
  );
}
