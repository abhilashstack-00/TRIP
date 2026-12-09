import { Suspense } from "react";
import { TripRoom } from "./TripRoom";

export default function TripPage({ params }: PageProps<"/trips/[id]">) {
  return (
    <Suspense
      fallback={
        <main className="page">
          <p className="hint">Opening the trip room…</p>
        </main>
      }
    >
      {params.then(({ id }) => (
        <TripRoom id={id} />
      ))}
    </Suspense>
  );
}
