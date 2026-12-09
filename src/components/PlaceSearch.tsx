"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { errorText, supabase } from "@/lib/supabase";
import { roadKm, straightKm } from "@/lib/geo";
import { api, saveGem, savePlace } from "@/lib/places";
import type { FoundPlace, NearbyName, Place } from "@/lib/types";

type Props = {
  /** Called with the chosen place, already saved in our shared place list. */
  onPick: (place: Place) => void | Promise<void>;
  /** Shows distances from this point and suggests well-known places around it, for example the trip's destination. */
  near?: { lat: number; lng: number; name: string };
  placeholder?: string;
  buttonLabel?: string;
  /** The input's accessible name. */
  label: string;
  /** Places already chosen (the trip's destination and list), left out of the suggestions. */
  taken?: Place[];
};

type Option = { key: string; name: string; where: string; pick: () => Promise<Place> };

type Stage =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "results"; query: string; options: Option[]; indiaFailed: boolean }
  | { kind: "error"; text: string };

type OurPlace = Place & { osm_id?: string | null };

/** Lowercase, no accents, punctuation as spaces: "Hidimba Devi Temple, Dhungri" → "hidimba devi temple dhungri". */
function norm(text: string) {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Edits (typos, missing or extra letters, swapped neighbours) to turn a into b, giving up past max. */
function edits(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], prev2[j - 2] + 1);
    }
    if (Math.min(...row) > max) return max + 1;
    prev2 = prev;
    prev = row;
  }
  return prev[b.length];
}

/**
 * 3: the name starts with what was typed. 2: a word in it does. 1: it contains it.
 * 0.5: close enough with a typo or two ("murugeshwar" for Murudeshwar). 0: no match.
 */
function matchScore(name: string, typed: string) {
  const n = norm(name);
  if (!typed) return 0;
  if (n.startsWith(typed)) return 3;
  const tails = n.split(" ").map((_, i, words) => words.slice(i).join(" "));
  if (tails.some((t) => t.startsWith(typed))) return 2;
  if (typed.length >= 3 && n.includes(typed)) return 1;
  if (typed.length < 4) return 0;
  // Compare with the start of the name (or of a later word) of about the same length.
  const max = typed.length >= 7 ? 2 : 1;
  return tails.some((t) => [-1, 0, 1].some((d) => edits(typed, t.slice(0, typed.length + d), max) <= max)) ? 0.5 : 0;
}

// Nearby lists loaded (or loading) in this tab, by rounded centre.
const nearbyLoads = new Map<string, Promise<NearbyName[]>>();

function loadNearby(key: string, near: { lat: number; lng: number }): Promise<NearbyName[]> {
  let load = nearbyLoads.get(key);
  if (!load) {
    load = api<{ places: NearbyName[] }>(`/api/places/nearby?lat=${near.lat.toFixed(4)}&lng=${near.lng.toFixed(4)}`).then(
      (b) => b.places,
      () => {
        nearbyLoads.delete(key); // try again next time
        return []; // suggestions are a nice extra; saved places and the India search work without them
      },
    );
    nearbyLoads.set(key, load);
  }
  return load;
}

/**
 * Add any place in India by name. While typing, suggestions come from places friends already saved and
 * from well-known places around the trip. Enter (or the button) searches all of India.
 */
export function PlaceSearch({ onPick, near, placeholder, buttonLabel = "Find", label, taken = [] }: Props) {
  const id = useId();
  const listId = `${id}-list`;
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState<Stage>({ kind: "idle" });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // Saved places for the last query the database answered, and that query.
  const [ours, setOurs] = useState<{ q: string; places: OurPlace[] }>({ q: "", places: [] });
  const nearKey = near ? `${near.lat.toFixed(2)},${near.lng.toFixed(2)}` : "";
  const [nearby, setNearby] = useState<{ key: string; places: NearbyName[] } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(0);
  const nearLat = near?.lat;
  const nearLng = near?.lng;

  // Start loading nearby suggestions as soon as the box appears, so they're ready when typing starts.
  useEffect(() => {
    if (nearLat === undefined || nearLng === undefined) return;
    let live = true;
    loadNearby(nearKey, { lat: nearLat, lng: nearLng }).then((places) => {
      if (live) setNearby({ key: nearKey, places });
    });
    return () => {
      live = false;
    };
  }, [nearKey, nearLat, nearLng]);

  const where = (p: { lat: number; lng: number; district: string | null; state: string | null }) => {
    const bits = [p.district, p.state].filter(Boolean).join(", ");
    const far = near ? `${roadKm(near, p)} km from ${near.name}` : "";
    return [bits, far].filter(Boolean).join(" · ");
  };

  const far = (p: NearbyName) => !near || straightKm(near, p) > 30;
  const isTaken = (p: { id: string; name: string; lat: number; lng: number }) =>
    taken.some((t) => t.id === p.id || t.wikidata_id === p.id || (norm(t.name) === norm(p.name) && straightKm(t, p) < 3));

  // Suggestions for what is typed now, worked out on every render from the lists we hold.
  const typed = norm(query);
  // While the database catches up with the typing, keep showing earlier answers that still match.
  const oursHits =
    typed.length < 2
      ? []
      : (ours.q === typed ? ours.places : ours.places.filter((p) => matchScore(p.name, typed) > 0))
          .filter((p) => !isTaken(p))
          .slice(0, 5);
  const nearbyList = nearby?.key === nearKey ? nearby.places : [];
  const nearbyHits = (
    typed
      ? nearbyList
          // Match the name or another spelling of it, but weigh the name a little higher.
          .map((p) => ({ p, score: Math.max(matchScore(p.name, typed), ...(p.aliases ?? []).map((a) => matchScore(a, typed) * 0.9)) }))
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score || b.p.sitelinks - a.p.sitelinks)
          .map((x) => x.p)
      : // Nothing typed yet: the best-known places close by, then further out.
        [...nearbyList].sort((a, b) => Number(far(a)) - Number(far(b)) || b.sitelinks - a.sitelinks)
  )
    .filter((p) => !isTaken(p))
    .filter((p) => !oursHits.some((o) => o.wikidata_id === p.id || (norm(o.name) === norm(p.name) && straightKm(o, p) < 3)))
    .slice(0, typed ? 8 - oursHits.length : 6);

  const suggestions: (Option & { india?: boolean })[] = [
    ...oursHits.map((p) => ({ key: p.id, name: p.name, where: where(p), pick: async () => p as Place })),
    ...nearbyHits.map((p) => ({
      key: p.id,
      name: p.name,
      where: [p.type, near ? `${roadKm(near, p)} km from ${near.name}` : ""].filter(Boolean).join(" · "),
      pick: () => saveGem(p),
    })),
    ...(typed.length >= 2
      ? [{ key: "india", name: `Search all of India for “${query.trim()}”`, where: "", pick: async () => ({}) as Place, india: true }]
      : []),
  ];
  const showList = open && suggestions.length > 0 && stage.kind !== "busy";

  function onType(value: string) {
    setQuery(value);
    setOpen(true);
    setActive(-1);
    if (stage.kind !== "busy") setStage({ kind: "idle" });
    if (timer.current) clearTimeout(timer.current);
    const q = value.trim();
    if (q.length < 2) return;
    const ticket = ++latest.current;
    timer.current = setTimeout(async () => {
      const { data } = await supabase().rpc("search_places", { p_query: q, p_limit: 6 });
      if (ticket === latest.current) setOurs({ q: norm(q), places: (data ?? []) as OurPlace[] });
    }, 150);
  }

  async function searchIndia(q: string) {
    setOpen(false);
    setStage({ kind: "busy" });

    const [saved, india] = await Promise.allSettled([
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
    if (saved.status === "rejected" && india.status === "rejected") {
      return setStage({ kind: "error", text: errorText(india.reason) });
    }

    const ourList = saved.status === "fulfilled" ? saved.value : [];
    const found = india.status === "fulfilled" ? india.value : [];
    // Skip India results that are already in our list (same map id, or same name close by).
    const fresh = found.filter(
      (f) =>
        !ourList.some(
          (p) => (f.osm_id && p.osm_id === f.osm_id) || (p.name.toLowerCase() === f.name.toLowerCase() && straightKm(p, f) < 5),
        ),
    );
    setStage({
      kind: "results",
      query: q,
      indiaFailed: india.status === "rejected",
      options: [
        ...ourList.map((p) => ({ key: p.id, name: p.name, where: where(p), pick: async () => p as Place })),
        ...fresh.map((f) => ({ key: f.osm_id ?? f.label, name: f.name, where: where(f), pick: () => savePlace(f) })),
      ],
    });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (q.length >= 2) searchIndia(q);
  }

  async function choose(option: Option & { india?: boolean }) {
    if (option.india) return searchIndia(query.trim());
    setOpen(false);
    setStage({ kind: "busy" });
    try {
      await onPick(await option.pick());
      setQuery("");
      setOurs({ q: "", places: [] });
      setStage({ kind: "idle" });
    } catch (err) {
      setStage({ kind: "error", text: errorText(err) });
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, suggestions.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && showList && active >= 0 && suggestions[active]) {
      e.preventDefault();
      choose(suggestions[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
      setActive(-1);
    }
  }

  const busy = stage.kind === "busy";
  // In the trip room there's a map to tap; on the new-trip form there isn't.
  const orTap = near ? ", or tap the spot on the map" : "";

  return (
    <div>
      <div className="suggest-wrap">
        <form className="addbar" onSubmit={submit}>
          <input
            role="combobox"
            aria-label={label}
            aria-autocomplete="list"
            aria-expanded={showList}
            aria-controls={listId}
            aria-activedescendant={showList && active >= 0 ? `${id}-opt-${active}` : undefined}
            placeholder={placeholder ?? "Place name"}
            autoComplete="off"
            value={query}
            onChange={(e) => onType(e.target.value)}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={onKeyDown}
          />
          <button className="btn" disabled={busy || query.trim().length < 2}>
            {busy ? "Looking…" : buttonLabel}
          </button>
        </form>

        {showList ? (
          <div className="suggest">
            {!typed && near ? <div className="suggest-head">Well-known places near {near.name}</div> : null}
            <ul id={listId} role="listbox" aria-label={`Suggestions for ${label.toLowerCase()}`}>
              {suggestions.map((o, i) => (
                <li
                  key={o.key}
                  id={`${id}-opt-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className={o.india ? "india" : undefined}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(o)}
                >
                  {o.name}
                  {o.where ? <span className="sub">{o.where}</span> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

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
