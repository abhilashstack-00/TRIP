"use client";

import { PlaceSearch } from "@/components/PlaceSearch";
import { directionsUrl } from "@/lib/gmaps";
import { driveTime, localWay, roadKm } from "@/lib/geo";
import type { Place, TripPlace } from "@/lib/types";
import type { RoomPerson } from "./TripRoom";

type Props = {
  /** The admin has locked the plan: no adding or removing. */
  locked: boolean;
  main: Place;
  hilly: boolean;
  numbered: { tp: TripPlace; n: number }[];
  people: Record<string, RoomPerson>;
  /** How many days the trip has, for the day menu. */
  dayCount: number;
  /** Moves a place to a day, or off the days with null. */
  onSetDay: (tp: TripPlace, day: number | null) => void;
  onAdd: (place: Place) => Promise<void>;
  onRemove: (tp: TripPlace) => void;
};

const SOURCE_LABELS: Record<TripPlace["source"], string> = {
  name: "Typed name",
  map: "Picked on the map",
  reel: "From a reel",
  text: "From a tip",
  gem: "Hidden gem",
};

export function PlacesPanel(props: Props) {
  const { locked, main, hilly, numbered, people, dayCount, onSetDay, onAdd, onRemove } = props;

  return (
    <>
      {locked ? (
        <div className="notice" role="status">
          The plan is locked, so the list is frozen. See the Plan tab.
        </div>
      ) : (
        <>
          <PlaceSearch
            label="Add a place"
            placeholder="Place name"
            buttonLabel="Add place"
            near={main}
            taken={[main, ...numbered.map(({ tp }) => tp.place)]}
            onPick={onAdd}
          />
          <p className="hint">
            Search by name, tap the map, or browse Hidden gems. Every place you add goes on the day it fits best, and
            anyone can remove one. Change days and the visiting order in the Plan tab.
          </p>
        </>
      )}

      {numbered.length === 0 ? <div className="empty">No places yet. Add the first one above.</div> : null}

      {numbered.map(({ tp, n }) => {
        const p = tp.place;
        const km = roadKm(main, p);

        return (
          <article key={tp.id} className="card on">
            <span className="num" aria-label={`Place ${n}`}>
              {n}
            </span>
            <div>
              <h3>{p.name}</h3>
              <div className="sub">
                {p.type}, added by {people[tp.added_by]?.name ?? "someone who left"}
              </div>
              {tp.note ? <div>{tp.note}</div> : null}
              <span className={`tag${tp.source === "reel" || tp.source === "gem" ? " reel" : ""}`}>
                {SOURCE_LABELS[tp.source]}
                {tp.source === "gem" && p.hype_score ? `, buzz ${p.hype_score}` : ""}
              </span>
              {locked && tp.day_no ? <span className="tag short">Day {tp.day_no}</span> : null}
              {p.crowd_level ? <span className="tag">{p.crowd_level}</span> : null}
              <span className="tag">{localWay(km, p.type)}</span>
            </div>
            <div className="cost">
              {km} km
              <div className="sub">about {driveTime(km, hilly)}</div>
            </div>
            <div className="votes">
              {locked ? null : (
                <select
                  className="day-pick"
                  aria-label={`Day for ${p.name}`}
                  value={tp.day_no && tp.day_no <= dayCount ? tp.day_no : ""}
                  onChange={(e) => onSetDay(tp, e.target.value ? Number(e.target.value) : null)}
                >
                  <option value="">No day</option>
                  {Array.from({ length: dayCount }, (_, i) => (
                    <option key={i + 1} value={i + 1}>
                      Day {i + 1}
                    </option>
                  ))}
                </select>
              )}
              <a
                className="ghost"
                href={directionsUrl([p])}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Directions to ${p.name} in Google Maps`}
              >
                Directions
              </a>
              {locked ? null : (
                <button type="button" onClick={() => onRemove(tp)} aria-label={`Remove ${p.name}`}>
                  Remove
                </button>
              )}
            </div>
          </article>
        );
      })}
    </>
  );
}
