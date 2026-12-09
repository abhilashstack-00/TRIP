"use client";

import { useState, type FormEvent } from "react";
import { errorText, supabase } from "@/lib/supabase";
import { roadKm, straightKm } from "@/lib/geo";
import { api, savePlace } from "@/lib/places";
import type { FoundPlace, Place } from "@/lib/types";

type Props = {
  /** Called with the chosen place, already saved in our shared place list. */
  onPick: (place: Place) => void | Promise<void>;
  /** Shows distances from this point, for example the trip's main destination. */
  near?: { lat: number; lng: number; name: string };
  placeholder?: string;
  buttonLabel?: string;
  /** The input's accessible name. */
  label: string;
};

type Option = { key: string; name: string; where: string; pick: () => Promise<Place> };

type Stage =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "results"; query: string; options: Option[]; indiaFailed: boolean }
  | { kind: "error"; text: string };

type OurPlace = Place & { osm_id?: string | null };

/** Add any place in India by name: our own place list and an India-wide search, side by side. */
export function PlaceSearch({ onPick, near, placeholder, buttonLabel = "Find", label }: Props) {
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState<Stage>({ kind: "idle" });

  const where = (p: { lat: number; lng: number; district: string | null; state: string | null }) => {
    const bits = [p.district, p.state].filter(Boolean).join(", ");
    const far = near ? `${roadKm(near, p)} km from ${near.name}` : "";
    return [bits, far].filter(Boolean).join(" · ");
  };

  async function search(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (q.length < 2) return;
    setStage({ kind: "busy" });

    const [ours, india] = await Promise.allSettled([
      supabase()
        .rpc("search_places", { p_query: q, p_limit: 6 })
        .then(({ data, error }) => {
          if (error) throw error;
          return (data ?? []) as OurPlace[];
        }),
      api<{ results: FoundPlace[] }>(`/api/places/search?q=${encodeURIComponent(q)}`, "Search failed. Try again.").then(
        (b) => b.results,
      ),
    ]);
    if (ours.status === "rejected" && india.status === "rejected") {
      return setStage({ kind: "error", text: errorText(india.reason) });
    }

    const saved = ours.status === "fulfilled" ? ours.value : [];
    const found = india.status === "fulfilled" ? india.value : [];
    // Skip India results that are already in our list (same map id, or same name close by).
    const fresh = found.filter(
      (f) =>
        !saved.some(
          (p) => (f.osm_id && p.osm_id === f.osm_id) || (p.name.toLowerCase() === f.name.toLowerCase() && straightKm(p, f) < 5),
        ),
    );
    setStage({
      kind: "results",
      query: q,
      indiaFailed: india.status === "rejected",
      options: [
        ...saved.map((p) => ({ key: p.id, name: p.name, where: where(p), pick: async () => p as Place })),
        ...fresh.map((f) => ({ key: f.osm_id ?? f.label, name: f.name, where: where(f), pick: () => savePlace(f) })),
      ],
    });
  }

  async function choose(option: Option) {
    setStage({ kind: "busy" });
    try {
      await onPick(await option.pick());
      setQuery("");
      setStage({ kind: "idle" });
    } catch (err) {
      setStage({ kind: "error", text: errorText(err) });
    }
  }

  const busy = stage.kind === "busy";
  // In the trip room there's a map to tap; on the new-trip form there isn't.
  const orTap = near ? ", or tap the spot on the map" : "";

  return (
    <div>
      <form className="addbar" onSubmit={search}>
        <input
          aria-label={label}
          placeholder={placeholder ?? "Place name"}
          autoComplete="off"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (stage.kind !== "busy") setStage({ kind: "idle" });
          }}
        />
        <button className="btn" disabled={busy || query.trim().length < 2}>
          {busy ? "Looking…" : buttonLabel}
        </button>
      </form>

      {stage.kind === "error" ? (
        <div className="notice err" style={{ marginTop: 10 }} role="alert">
          {stage.text}
        </div>
      ) : null}

      {stage.kind === "results" ? (
        stage.options.length ? (
          <div className="notice" style={{ marginTop: 10 }}>
            <b>Which place is it?</b>
            {stage.indiaFailed ? " (The India-wide search didn't answer, so these are from places friends saved.)" : null}
            <div className="opts">
              {stage.options.map((o) => (
                <button key={o.key} type="button" className="ghost" onClick={() => choose(o)} style={{ whiteSpace: "normal", textAlign: "left" }}>
                  <span>
                    {o.name}
                    <span className="sub" style={{ display: "block", fontWeight: 400 }}>
                      {o.where}
                    </span>
                  </span>
                </button>
              ))}
              <button type="button" className="ghost" onClick={() => setStage({ kind: "idle" })}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="notice err" style={{ marginTop: 10 }} role="alert">
            {stage.indiaFailed
              ? `The India-wide search isn't answering right now. Try again in a minute${orTap}.`
              : `No place in India matches “${stage.query}”. KK Squad is for trips inside India, so places abroad can't be added. Check the spelling, try a nearby town${orTap}.`}
          </div>
        )
      ) : null}
    </div>
  );
}
