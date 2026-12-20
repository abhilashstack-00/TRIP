"use client";

import { useState } from "react";
import { PlaceReviews } from "@/components/PlaceReviews";
import { PlaceSearch } from "@/components/PlaceSearch";
import type { GemArea, Spot } from "@/components/TripMap";
import { driveTime, roadKm, straightKm } from "@/lib/geo";
import { GEM_GROUPS, filterGems, type GemFilter } from "@/lib/gems";
import { EXPLORE_KINDS, NEARBY_RADII, SIGHT_RADII, type ExploreKind } from "@/lib/placekinds";
import { postLinks, searchWords } from "@/lib/posts";
import { errorText } from "@/lib/supabase";
import type { Gem, NearbySpot, Place } from "@/lib/types";

type Loaded = { loading: boolean; error: string | null; retry: () => void };

type Props = {
  /** The admin has locked the plan: browsing still works, adding doesn't. */
  locked: boolean;
  main: Place;
  hilly: boolean;
  kind: ExploreKind;
  onKind: (kind: ExploreKind) => void;
  area: GemArea;
  /** Places the search can centre on: the main destination, then the trip's places. */
  centres: Spot[];
  onCentre: (spot: Spot) => void;
  onRadius: (km: number) => void;
  filter: GemFilter;
  onFilter: (filter: GemFilter) => void;
  gems: Loaded & { gems: Gem[]; readsMissing: boolean };
  /** The filtered sights, also shown as blue dots on the map. */
  shownGems: Gem[];
  spots: Loaded & { spots: NearbySpot[] };
  /** Is this already on the trip? */
  onTrip: (p: { name: string; lat: number; lng: number; wikidataId?: string }) => boolean;
  onAddGem: (gem: Gem) => Promise<void>;
  onAddNearby: (spot: NearbySpot) => Promise<void>;
  /** The main destination and the trip's places, so the name search doesn't offer them again. */
  taken: Place[];
  onAddByName: (place: Place) => Promise<void>;
};

/** How far a hotel or cafe is, finer than whole km since they're usually close: "0.6 km", "a short walk". */
function nearText(from: Spot, to: Spot, hilly: boolean) {
  const km = straightKm(from, to) * 1.4;
  return {
    km: km < 10 ? `${Math.max(0.1, Math.round(km * 10) / 10).toFixed(1)} km` : `${Math.round(km)} km`,
    away: km < 1.2 ? "a short walk" : `about ${driveTime(km, hilly)}`,
  };
}

const same = (a: Spot, b: Spot) => Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lng - b.lng) < 1e-4;

/** Where to read and watch more about a sight. */
function buzzLinks(gem: Gem, main: Place) {
  return [
    ...postLinks(gem, main),
    { label: "Reddit", href: `https://www.reddit.com/search/?q=${encodeURIComponent(searchWords(gem, main))}` },
    ...(gem.wikiUrl ? [{ label: "Wikipedia", href: gem.wikiUrl }] : []),
  ];
}

const KIND_HINTS: Record<Exclude<ExploreKind, "sights">, { what: string; plan: string }> = {
  stays: {
    what: "Hotels, guest houses and resorts",
    plan: "A stay you add ends its day in the plan, and the next day starts from it.",
  },
  cafes: { what: "Cafes", plan: "One you reach around lunchtime becomes the lunch stop in the plan." },
  food: { what: "Restaurants", plan: "One you reach around lunchtime becomes the lunch stop in the plan." },
};

export function ExplorePanel(props: Props) {
  const { locked, main, hilly, kind, onKind, area, centres, onCentre, onRadius, filter, onFilter } = props;
  const { gems, shownGems, spots, onTrip, onAddGem, onAddNearby, taken, onAddByName } = props;
  const [adding, setAdding] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ id: string; text: string } | null>(null);
  /** The place whose reviews are open. One at a time, since each opens a Google map. */
  const [reviewed, setReviewed] = useState<string | null>(null);

  const picked = centres.findIndex((c) => same(c, area));
  const options = picked >= 0 ? centres : [...centres, area];
  const radii: readonly number[] = kind === "sights" ? SIGHT_RADII : NEARBY_RADII;
  const label = EXPLORE_KINDS.find((k) => k.id === kind)!.label;
  const state: Loaded = kind === "sights" ? gems : spots;

  const counts = (group: string) => filterGems(gems.gems, { ...filter, group }).length;

  async function add(id: string, run: () => Promise<void>) {
    setAdding(id);
    setFailed(null);
    try {
      await run();
    } catch (err) {
      setFailed({ id, text: errorText(err) });
    } finally {
      setAdding(null);
    }
  }

  /** "Add to trip", or "On the trip" once it's there, plus any error from adding it. */
  const addButton = (id: string, on: boolean, run: () => Promise<void>) => (
    <div className="votes">
      {on ? (
        <span className="tag short">On the trip</span>
      ) : (
        <button type="button" onClick={() => add(id, run)} disabled={locked || adding === id}>
          {adding === id ? "Adding…" : "Add to trip"}
        </button>
      )}
      {failed?.id === id ? (
        <span className="who" role="alert" style={{ color: "var(--bad)" }}>
          {failed.text}
        </span>
      ) : null}
    </div>
  );

  const reviewsButton = (id: string, name: string) => {
    const open = reviewed === id;
    return (
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`reviews-${id}`}
        aria-label={`${open ? "Hide reviews" : "Reviews"} of ${name}`}
        onClick={() => setReviewed(open ? null : id)}
      >
        {open ? "Hide reviews" : "Reviews"}
      </button>
    );
  };

  return (
    <>
      {locked ? (
        <div className="notice" role="status">
          The plan is locked, so nothing can be added. You can still look around.
        </div>
      ) : (
        <PlaceSearch
          label="Add a place by name"
          placeholder="Place, hotel or cafe name"
          buttonLabel="Add place"
          near={main}
          taken={taken}
          onPick={onAddByName}
        />
      )}

      <div className="kinds" role="group" aria-label="What to look for">
        {EXPLORE_KINDS.map((k) => (
          <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => onKind(k.id)}>
            {k.label}
          </button>
        ))}
      </div>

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
            {radii.map((km) => (
              <option key={km} value={km}>
                {km} km
              </option>
            ))}
          </select>
        </label>
      </div>

      {kind === "sights" ? (
        <>
          <div className="chips" role="group" aria-label="Famous or lesser known">
            {(
              [
                ["famous", "Most talked about"],
                ["quiet", "Lesser known"],
              ] as const
            ).map(([mode, text]) => (
              <button key={mode} type="button" aria-pressed={filter.mode === mode} onClick={() => onFilter({ ...filter, mode })}>
                {text}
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
            Well-known spots within {area.radiusKm} km of {area.name} in a straight line (by road it&apos;s further).{" "}
            <b>Buzz</b> (1 to 100) is how much people read about a place on Wikipedia over the last 60 days, plus how
            many languages cover it. Tap <b>Reviews</b> for a place&apos;s Google rating. Tap a blue dot on the map, or tap anywhere on the map to look around another spot.
          </p>
          {gems.readsMissing ? (
            <div className="notice">
              Wikipedia was busy, so this list is ranked only by how many languages cover each place.{" "}
              <button type="button" className="ghost" style={{ minHeight: 32, marginLeft: 8 }} onClick={gems.retry}>
                Try again
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <p className="hint">
          {KIND_HINTS[kind].what} within {area.radiusKm} km of {area.name}, nearest first. {KIND_HINTS[kind].plan}{" "}
          Tap <b>Reviews</b> for a place&apos;s Google rating. Missing one? Add it by name above.
        </p>
      )}

      {state.error ? (
        <div className="notice err" role="alert">
          {state.error}{" "}
          <button type="button" className="ghost" style={{ minHeight: 32, marginLeft: 8 }} onClick={state.retry}>
            Try again
          </button>
        </div>
      ) : null}

      {state.loading ? (
        <div className="empty" role="status">
          Looking for {label.toLowerCase()} around {area.name}…
        </div>
      ) : null}

      {!state.loading && !state.error && (kind === "sights" ? shownGems : spots.spots).length === 0 ? (
        <div className="empty">
          {kind === "sights"
            ? `No ${filter.mode === "quiet" ? "lesser-known " : ""}places of this kind within ${area.radiusKm} km. Try a wider circle or another filter.`
            : `No ${label.toLowerCase()} on OpenStreetMap within ${area.radiusKm} km of ${area.name}. Try a wider circle, or add one by name above.`}
        </div>
      ) : null}

      {state.loading
        ? null
        : kind === "sights"
          ? shownGems.map((gem) => {
              const km = roadKm(main, gem);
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
                      {reviewsButton(gem.id, gem.name)}
                      {buzzLinks(gem, main).map((l) => (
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
                  {reviewed === gem.id ? <PlaceReviews id={`reviews-${gem.id}`} spot={gem} near={[]} /> : null}
                  {addButton(gem.id, onTrip({ ...gem, wikidataId: gem.id }), () => onAddGem(gem))}
                </article>
              );
            })
          : spots.spots.map((spot) => {
              const near = nearText(area, spot, hilly);
              const details = [
                spot.stars ? `${spot.stars}-star` : null,
                spot.cuisine,
                spot.veg === "only" ? "Pure veg" : spot.veg === "options" ? "Veg options" : null,
              ].filter(Boolean);
              return (
                <article key={spot.id} className="card spot">
                  <div>
                    <h3>{spot.name}</h3>
                    <div className="sub">
                      {spot.type}
                      {spot.locality && spot.locality !== spot.name ? `, ${spot.locality}` : ""}
                    </div>
                    {details.length ? <div className="sub">{details.join(" · ")}</div> : null}
                    <div className="links">
                      {reviewsButton(spot.id, spot.name)}
                      {postLinks(spot, main).map((l) => (
                        <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer">
                          {l.label}
                        </a>
                      ))}
                      {spot.website ? (
                        <a href={spot.website} target="_blank" rel="noopener noreferrer">
                          Website
                        </a>
                      ) : null}
                      {spot.phone ? <a href={`tel:${spot.phone.replace(/\s/g, "")}`}>Call</a> : null}
                    </div>
                  </div>
                  <div className="cost">
                    {near.km}
                    <div className="sub">{near.away}</div>
                  </div>
                  {reviewed === spot.id ? (
                    <PlaceReviews id={`reviews-${spot.id}`} spot={spot} near={[spot.locality, spot.district ?? spot.state]} />
                  ) : null}
                  {addButton(spot.id, onTrip(spot), () => onAddNearby(spot))}
                </article>
              );
            })}

      <p className="small">
        {kind === "sights"
          ? "Places, read counts and Buzz come from Wikidata and Wikipedia, not from Google. The Instagram, YouTube and Reddit links open a search there so you can see what people post."
          : "Hotels, cafes and restaurants come from OpenStreetMap, which volunteers keep up, so some are missing or out of date. The Instagram and YouTube links open a search there; Instagram may ask you to sign in."}
      </p>
    </>
  );
}
