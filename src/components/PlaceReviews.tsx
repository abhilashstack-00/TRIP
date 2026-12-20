"use client";

import { useEffect, useRef, useState } from "react";
import { mapBoxUrl, searchUrl } from "@/lib/gmaps";
import { api } from "@/lib/places";
import { errorText } from "@/lib/supabase";
import type { TalkVideo } from "@/lib/types";

type Spot = { name: string; lat: number; lng: number };

/** Google shows the card with the stars only when its map is at least this many pixels wide and tall. */
const BOX = 400;

/** Google's map box for a place. Where there's less room, as on a phone, it's drawn full size and shrunk to fit. */
function GoogleMapBox({ spot, near }: { spot: Spot; near: (string | null)[] }) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(BOX);

  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    watcher.observe(frame.current!);
    return () => watcher.disconnect();
  }, []);

  const scale = Math.min(1, width / BOX);
  return (
    <div ref={frame} className="map-box" style={{ height: BOX * scale }}>
      <iframe
        src={mapBoxUrl(spot, near)}
        title={`${spot.name} on Google Maps, with its rating`}
        style={{ width: Math.max(BOX, width), height: BOX, transform: `scale(${scale})` }}
        allowFullScreen
      />
    </div>
  );
}

const short = (n: number) => n.toLocaleString("en-IN", { notation: "compact", maximumFractionDigits: 1 });

function numbers(v: TalkVideo) {
  return [
    v.views !== null ? `${short(v.views)} views` : null,
    v.likes !== null ? `${short(v.likes)} likes` : null,
    v.comments !== null ? `${short(v.comments)} comments` : null,
    new Date(v.publishedAt).toLocaleDateString("en-IN", { month: "short", year: "numeric" }),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Is YouTube set up? Worked out when the site is built (see next.config.ts), since the key itself stays on the server. */
const hasTalk = process.env.NEXT_PUBLIC_HAS_YOUTUBE === "1";

/** The YouTube videos people post about a place, with YouTube's own numbers. Looked up when first shown. */
function Talk({ name, region }: { name: string; region: string }) {
  const [state, setState] = useState<{ videos?: TalkVideo[]; error?: string }>({});
  const [attempt, setAttempt] = useState(0);
  const params = new URLSearchParams({ name, region }).toString();

  useEffect(() => {
    let live = true;
    api<{ videos: TalkVideo[] }>(`/api/talk?${params}`, "Couldn't load YouTube. Try again.").then(
      ({ videos }) => live && setState({ videos }),
      (err) => live && setState({ error: errorText(err) }),
    );
    return () => {
      live = false;
    };
  }, [params, attempt]);

  if (state.error) {
    return (
      <div className="talk" role="alert">
        {state.error}{" "}
        <button
          type="button"
          className="linkish"
          onClick={() => {
            setState({});
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </button>
      </div>
    );
  }
  if (!state.videos) {
    return (
      <div className="talk" role="status">
        Looking on YouTube…
      </div>
    );
  }
  if (!state.videos.length) return <div className="talk">No YouTube videos found that name {name}.</div>;
  return (
    <>
      <ul className="talk" aria-label={`YouTube videos about ${name}`}>
        {state.videos.map((v) => (
          <li key={v.id}>
            <a href={`https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noopener noreferrer">
              {v.title}
            </a>
            <div className="sub">
              {v.channel} on YouTube
              <br />
              {numbers(v)}
            </div>
          </li>
        ))}
      </ul>
      <p className="small">
        Videos and their numbers come from YouTube (<a href="https://www.youtube.com/t/terms">terms</a>,{" "}
        <a href="https://policies.google.com/privacy">privacy</a>).
      </p>
    </>
  );
}

/**
 * What opens under a place when you tap Reviews: Google's map box with its stars, then the YouTube videos
 * about it when a YouTube key is set up. Nothing is asked of Google or YouTube until then.
 */
export function PlaceReviews({ id, spot, near }: { id: string; spot: Spot; near: (string | null)[] }) {
  // Sights don't come with their state, and the trip's own state can be wrong near a border.
  const area = near.some(Boolean) ? near : ["India"];
  return (
    <div id={id} className="reviews">
      <GoogleMapBox spot={spot} near={area} />
      <p>
        No stars showing? Tap the place&apos;s pin (Google doesn&apos;t rate whole towns), or{" "}
        <a href={searchUrl(spot.name, area)} target="_blank" rel="noopener noreferrer">
          look it up on Google Maps
        </a>
        .
      </p>
      {hasTalk ? <Talk name={spot.name} region={area.filter(Boolean).join(" ")} /> : null}
    </div>
  );
}
