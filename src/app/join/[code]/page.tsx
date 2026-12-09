import { Suspense } from "react";
import { TopBar } from "@/components/TopBar";
import { JoinTrip } from "./JoinTrip";

export default function JoinPage({ params }: PageProps<"/join/[code]">) {
  return (
    <>
      <TopBar title="You're invited" meta="A friend wants you in their trip room." />
      <main className="page">
        <Suspense fallback={<p className="hint">Loading…</p>}>
          {params.then(({ code }) => (
            <JoinTrip code={code} />
          ))}
        </Suspense>
      </main>
    </>
  );
}
