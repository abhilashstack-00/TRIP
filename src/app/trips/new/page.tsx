import { Suspense } from "react";
import { TopBar } from "@/components/TopBar";
import { NewTripForm } from "./NewTripForm";

export default function NewTripPage() {
  return (
    <>
      <TopBar title="Plan a new trip" meta="Pick where you're going. You can invite friends as soon as the room is open." />
      <main className="page">
        <Suspense fallback={<p className="hint">Loading…</p>}>
          <NewTripForm />
        </Suspense>
      </main>
    </>
  );
}
