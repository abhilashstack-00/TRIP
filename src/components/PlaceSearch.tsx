"use client";

import { useState, type FormEvent } from "react";
import { errorText, supabase } from "@/lib/supabase";
import { roadKm } from "@/lib/geo";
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

type Stage =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "ours"; query: string; results: Place[] }
  | { kind: "india"; query: string; results: FoundPlace[] }
  | { kind: "error"; text: string };

const PLACE_COLUMNS = "id, name, type, state, district, lat, lng, hype_score, crowd_level, avg_entry_inr";

/** Add a place by name: our own place list first, then a search across India. */
export function PlaceSearch({ onPick, near, placeholder, buttonLabel = "Find", label }: Props) {
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState<Stage>({ kind: "idle" });

  const where = (p: { lat: number; lng: number; district: string | null; state: string | null }) => {
    const bits = [p.district, p.state].filter(Boolean).join(", ");
    const far = near ? `${roadKm(near, p)} km from ${near.name}` : "";
    return [bits, far].filter(Boolean).join(" · ");
  };

  async function searchOurs(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (q.length < 2) return;
    setStage({ kind: "busy" });
    const { data, error } = await supabase().rpc("search_places", { p_query: q, p_limit: 6 });
    if (error) return setStage({ kind: "error", text: errorText(error) });
    if (!data?.length) return searchIndia(q);
    setStage({ kind: "ours", query: q, results: data as Place[] });
  }

  async function searchIndia(q: string) {
    setStage({ kind: "busy" });
    const { data } = await supabase().auth.getSession();
    const res = await fetch(`/api/places/search?q=${encodeURIComponent(q)}`, {
      headers: { authorization: `Bearer ${data.session?.access_token ?? ""}` },
    });
    const body = (await res.json().catch(() => ({}))) as { results?: FoundPlace[]; error?: string };
    if (!res.ok) return setStage({ kind: "error", text: body.error ?? "Search failed. Try again." });
    setStage({ kind: "india", query: q, results: body.results ?? [] });
  }

  async function pick(place: Place) {
    setStage({ kind: "busy" });
    try {
      await onPick(place);
      setQuery("");
      setStage({ kind: "idle" });
    } catch (err) {
      setStage({ kind: "error", text: errorText(err) });
    }
  }

  async function pickFound(found: FoundPlace) {
    setStage({ kind: "busy" });
    const sb = supabase();
    const existing = await sb.from("places").select(PLACE_COLUMNS).eq("osm_id", found.osm_id).maybeSingle();
    if (existing.data) return pick(existing.data as Place);

    const { data, error } = await sb
      .from("places")
      .insert({
        name: found.name,
        type: found.type,
        state: found.state,
        district: found.district,
        lat: found.lat,
        lng: found.lng,
        osm_id: found.osm_id,
      })
      .select(PLACE_COLUMNS)
      .single();
    if (error) return setStage({ kind: "error", text: errorText(error) });
    return pick(data as Place);
  }

  const busy = stage.kind === "busy";

  return (
    <div>
      <form className="addbar" onSubmit={searchOurs}>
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

      {stage.kind === "ours" ? (
        <div className="notice" style={{ marginTop: 10 }}>
          <b>Which place is it?</b>
          <div className="opts">
            {stage.results.map((p) => (
              <button key={p.id} type="button" className="ghost" onClick={() => pick(p)} style={{ whiteSpace: "normal", textAlign: "left" }}>
                <span>
                  {p.name}
                  <span className="sub" style={{ display: "block", fontWeight: 400 }}>
                    {where(p)}
                  </span>
                </span>
              </button>
            ))}
            <button type="button" className="ghost" onClick={() => searchIndia(stage.query)}>
              Not here? Search all of India
            </button>
          </div>
        </div>
      ) : null}

      {stage.kind === "india" ? (
        stage.results.length ? (
          <div className="notice" style={{ marginTop: 10 }}>
            <b>Found in India.</b> Which one is it?
            <div className="opts">
              {stage.results.map((p) => (
                <button key={p.osm_id} type="button" className="ghost" onClick={() => pickFound(p)} style={{ whiteSpace: "normal", textAlign: "left" }}>
                  <span>
                    {p.name}
                    <span className="sub" style={{ display: "block", fontWeight: 400 }}>
                      {where(p)}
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
            No place in India matches “{stage.query}”. KK Squad is for trips inside India, so places abroad can&apos;t be
            added. Check the spelling or try a nearby town.
          </div>
        )
      ) : null}
    </div>
  );
}
