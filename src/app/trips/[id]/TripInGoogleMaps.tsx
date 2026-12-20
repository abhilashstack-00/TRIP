"use client";

import { tripUrls } from "@/lib/gmaps";
import { tripKml } from "@/lib/kml";
import type { Trip } from "@/lib/types";
import type { TimedPlan } from "./PlanPanel";

/** Opens every planned place, in order, as one route in Google Maps (or as a few, for a long trip). */
export function WholeTripLinks({ plan, className }: { plan: TimedPlan; className?: string }) {
  const urls = tripUrls(plan.days.flatMap((d) => d.stops.map(({ tp }) => tp.place)));
  return urls.map((url, i) => (
    <a key={url} className={className} href={url} target="_blank" rel="noopener noreferrer">
      {urls.length > 1 ? `Open part ${i + 1} of the trip in Google Maps` : "Open the whole trip in Google Maps"}
    </a>
  ));
}

/** The whole trip in Google Maps: as a route to open now, or as pins and roads to keep there. */
export function TripInGoogleMaps({ trip, plan }: { trip: Trip; plan: TimedPlan }) {
  function download() {
    const file = new Blob([tripKml(trip.name, trip.start_date, plan.days, plan.unplanned)], {
      type: "application/vnd.google-earth.kml+xml",
    });
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${trip.name.replace(/[\\/:*?"<>|]/g, " ").trim() || "Trip"}.kml`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="plan-gmaps" aria-labelledby="gmaps-h">
      <h2 id="gmaps-h">The trip in Google Maps</h2>
      <WholeTripLinks plan={plan} className="ghost" />
      {plan.unplanned.length ? <p className="sub">The route leaves out places that aren&apos;t on a day yet.</p> : null}
      <details>
        <summary>Save every place in your Google Maps</summary>
        <p>You get a pin for each place with its day and time, and the roads between them. You need a computer for this, once.</p>
        <ol>
          <li>
            <button type="button" className="ghost" onClick={download}>
              Download the trip file
            </button>
          </li>
          <li>
            Open{" "}
            <a href="https://www.google.com/mymaps" target="_blank" rel="noopener noreferrer">
              Google My Maps
            </a>{" "}
            and sign in with the Google account you use on your phone.
          </li>
          <li>Create a new map, choose Import, and pick the file.</li>
          <li>On your phone, open Google Maps and tap You, then Maps.</li>
        </ol>
        <p>
          One of you can do this and share the map from My Maps. It&apos;s a copy, so changes made here later don&apos;t show up there.
        </p>
      </details>
    </section>
  );
}
