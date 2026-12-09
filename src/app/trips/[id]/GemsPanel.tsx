"use client";

import { useState } from "react";
import type { GemArea, Spot } from "@/components/TripMap";
import { driveTime, roadKm } from "@/lib/geo";
import { GEM_GROUPS, GEM_RADII, filterGems, type GemFilter } from "@/lib/gems";
import { errorText } from "@/lib/supabase";
import type { Gem, Place } from "@/lib/types";

type Props = {
  main: Place;
  hilly: boolean;
  area: GemArea;
  /** Places the search can centre on: the main destination, then the trip's list. */
  centres: Spot[];
  onCentre: (spot: Spot) => void;
  onRadius: (km: number) => void;
  filter: GemFilter;
  onFilter: (filter: GemFilter) => void;
  state: { loading: boolean; gems: Gem[]; readsMissing: boolean; error: string | null; retry: () => void };
  /** The filtered list, also shown as blue dots on the map. */
  shown: Gem[];
  onList: (gem: Gem) => boolean;
  onAdd: (gem: Gem) => Promise<void>;
};

const same = (a: Spot, b: Spot) => Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lng - b.lng) < 1e-4;

/** Links that open a search on each site, so the group can see what people post about a place. */
function buzzLinks(gem: Gem, region: string) {
  const q = encodeURIComponent(`${gem.name} ${region}`);
  const tag = gem.name.split(",")[0].toLowerCase().replace(/[^a-z0-9]/g, "");
  return [
    { label: "Instagram", href: `https://www.instagram.com/explore/tags/${tag}/` },
    { label: "YouTube", href: `https://www.youtube.com/results?search_query=${q}` },
    { label: "Reddit", href: `https://www.reddit.com/search/?q=${q}` },
    ...(gem.wikiUrl ? [{ label: "Wikipedia", href: gem.wikiUrl }] : []),
  ];
}

export function GemsPanel(props: Props) {
  const { main, hilly, area, centres, onCentre, onRadius, filter, onFilter, state, shown, onList, onAdd } = props;
  const [adding, setAdding] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ id: string; text: string } | null>(null);

  const picked = centres.findIndex((c) => same(c, area));
  const options = picked >= 0 ? centres : [...centres, area];
  const region = main.state ?? main.name;

  const counts = (group: string) => filterGems(state.gems, { ...filter, group }).length;

  async function add(gem: Gem) {
    setAdding(gem.id);
    setFailed(null);
    try {
      await onAdd(gem);
    } catch (err) {
      setFailed({ id: gem.id, text: errorText(err) });
    } finally {
      setAdding(null);
    }
  }

  return (
    <>
      <div className="gem-bar">
        <label className="field">
          Around
          <select
            value={picked >= 0 ? picked : options.length - 1}
            onChange={(e) => onCentre(options[Number(e.target.value)])}
          >
            {options.map((c, i) => (
              <option key={`${c.lat},${c.lng}`} value={i}>
                {c.name}
                {i === 0 ? " (main destination)" : i >= centres.length ? " (from the map)" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Within
          <select value={area.radiusKm} onChange={(e) => onRadius(Number(e.target.value))}>
            {GEM_RADII.map((km) => (
              <option key={km} value={km}>
                {km} km
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="chips" role="group" aria-label="Famous or lesser known">
        {(
          [
            ["famous", "Most talked about"],
            ["quiet", "Lesser known"],
          ] as const
        ).map(([mode, label]) => (
          <button key={mode} type="button" aria-pressed={filter.mode === mode} onClick={() => onFilter({ ...filter, mode })}>
            {label}
          </button>
        ))}
      </div>
      <div className="chips" role="group" aria-label="Kind of place">
        <button type="button" aria-pressed={filter.group === "all"} onClick={() => onFilter({ ...filter, group: "all" })}>
          All
        </button>
        {GEM_GROUPS.filter((g) => counts(g.id) > 0).map((g) => (
          <button key={g.id} type="button" aria-pressed={filter.group === g.id} onClick={() => onFilter({ ...filter, group: g.id })}>
            {g.label}
          </button>
        ))}
      </div>

      <p className="hint">
        Well-known spots within {area.radiusKm} km of {area.name} in a straight line (by road it&apos;s further). <b>Buzz</b> (1 to 100) is how much people read about a
        place on Wikipedia over the last 60 days, plus how many languages cover it. Tap a blue dot on the map, or tap
        anywhere on the map to look around another spot.
      </p>

      {state.readsMissing ? (
        <div className="notice">
          Wikipedia was busy, so this list is ranked only by how many languages cover each place.{" "}
          <button type="button" className="ghost" style={{ minHeight: 32, marginLeft: 8 }} onClick={state.retry}>
            Try again
          </button>
        </div>
      ) : null}

      {state.error ? (
        <div className="notice err" role="alert">
          {state.error}{" "}
          <button type="button" className="ghost" style={{ minHeight: 32, marginLeft: 8 }} onClick={state.retry}>
            Try again
          </button>
        </div>
      ) : null}

      {state.loading ? <div className="empty" role="status">Looking up places around {area.name}…</div> : null}

      {!state.loading && !state.error && shown.length === 0 ? (
        <div className="empty">
          No {filter.mode === "quiet" ? "lesser-known " : ""}places of this kind within {area.radiusKm} km. Try a wider
          circle or another filter.
        </div>
      ) : null}

      {!state.loading
        ? shown.map((gem) => {
            const km = roadKm(main, gem);
            const listed = onList(gem);
            return (
              <article key={gem.id} className="card gem">
                <span className="num buzz" aria-label={`Buzz ${gem.buzz} out of 100`}>
                  {gem.buzz}
                </span>
                <div>
                  <h3>{gem.name}</h3>
                  <div className="sub">
                    {gem.type}
                    {gem.reads60d !== null ? ` · ${gem.reads60d.toLocaleString("en-IN")} Wikipedia reads in 60 days` : ""}
                  </div>
                  <div className="links">
                    {buzzLinks(gem, region).map((l) => (
                      <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer">
                        {l.label}
                      </a>
                    ))}
                  </div>
                </div>
                <div className="cost">
                  {km} km
                  <div className="sub">about {driveTime(km, hilly)}</div>
                </div>
                <div className="votes">
                  {listed ? (
                    <span className="tag short">On the list</span>
                  ) : (
                    <button type="button" onClick={() => add(gem)} disabled={adding === gem.id}>
                      {adding === gem.id ? "Adding…" : "Add to trip"}
                    </button>
                  )}
                  {failed?.id === gem.id ? (
                    <span className="who" role="alert" style={{ color: "var(--bad)" }}>
                      {failed.text}
                    </span>
                  ) : null}
                </div>
              </article>
            );
          })
        : null}

      <p className="small">
        Places and read counts come from Wikidata and Wikipedia. The Instagram, YouTube and Reddit links open a search
        there so you can see what people post.
      </p>
    </>
  );
}
