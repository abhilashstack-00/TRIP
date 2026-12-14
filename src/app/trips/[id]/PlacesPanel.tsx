"use client";

import { PlaceSearch } from "@/components/PlaceSearch";
import { driveTime, localWay, roadKm } from "@/lib/geo";
import type { Place, TripPlace, Vote, VoteValue } from "@/lib/types";
import type { RoomPerson } from "./TripRoom";

type Props = {
  /** The admin has locked the plan: no adding, voting or removing. */
  locked: boolean;
  meId: string;
  isAdmin: boolean;
  main: Place;
  hilly: boolean;
  numbered: { tp: TripPlace; n: number }[];
  votes: Vote[];
  people: Record<string, RoomPerson>;
  memberCount: number;
  shortlisted: (tp: TripPlace) => boolean;
  onVote: (tp: TripPlace, value: VoteValue) => void;
  onAdd: (place: Place) => Promise<void>;
  onRemove: (tp: TripPlace) => void;
};

const VOTE_LABELS: [VoteValue, string][] = [
  ["up", "Yes"],
  ["maybe", "Maybe"],
  ["skip", "Skip"],
];

const SOURCE_LABELS: Record<TripPlace["source"], string> = {
  name: "Typed name",
  map: "Picked on the map",
  reel: "From a reel",
  text: "From a tip",
  gem: "Hidden gem",
};

export function PlacesPanel(props: Props) {
  const { locked, meId, isAdmin, main, hilly, numbered, votes, people, memberCount, shortlisted, onVote, onAdd, onRemove } = props;
  const need = Math.floor(memberCount / 2) + 1;

  const ups = (tp: TripPlace) => votes.filter((v) => v.trip_place_id === tp.id && v.value === "up").length;
  const sorted = [...numbered].sort((a, b) => ups(b.tp) - ups(a.tp) || a.n - b.n);

  return (
    <>
      {locked ? (
        <div className="notice" role="status">
          The plan is locked, so the list and votes are frozen. See the Plan tab.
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
            Search by name, tap the map, or browse Hidden gems. A place makes the shortlist with {need} of {memberCount} yes{" "}
            {need === 1 ? "vote" : "votes"}.
          </p>
        </>
      )}

      {sorted.length === 0 ? <div className="empty">No places yet. Add the first one above.</div> : null}

      {sorted.map(({ tp, n }) => {
        const p = tp.place;
        const km = roadKm(main, p);
        const on = shortlisted(tp);
        const mine = votes.find((v) => v.trip_place_id === tp.id && v.user_id === meId)?.value;
        const count = (value: VoteValue) => votes.filter((v) => v.trip_place_id === tp.id && v.value === value).length;
        const yesNames = votes
          .filter((v) => v.trip_place_id === tp.id && v.value === "up")
          .map((v) => people[v.user_id]?.name ?? "Friend");
        const canRemove = !locked && (tp.added_by === meId || isAdmin);

        return (
          <article key={tp.id} className={`card${on ? " on" : ""}`}>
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
              {on ? <span className="tag short">Shortlisted</span> : null}
              {p.crowd_level ? <span className="tag">{p.crowd_level}</span> : null}
              <span className="tag">{localWay(km, p.type)}</span>
            </div>
            <div className="cost">
              {km} km
              <div className="sub">about {driveTime(km, hilly)}</div>
            </div>
            <div className="votes">
              {VOTE_LABELS.map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={mine === value ? "mine" : ""}
                  aria-pressed={mine === value}
                  disabled={locked}
                  onClick={() => onVote(tp, value)}
                >
                  {label} {count(value)}
                </button>
              ))}
              {canRemove ? (
                <button type="button" onClick={() => onRemove(tp)} style={{ color: "var(--mute)", background: "none" }}>
                  Remove
                </button>
              ) : null}
              <span className="who">{yesNames.length ? yesNames.join(", ") : "No yes votes yet"}</span>
            </div>
          </article>
        );
      })}
    </>
  );
}
