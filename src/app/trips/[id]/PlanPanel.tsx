"use client";

import { useEffect, useState, type DragEvent, type FormEvent } from "react";
import { PlaceReviews } from "@/components/PlaceReviews";
import { estimate, money, placeCost, roundRupees, TIERS, TRAVEL, withOwnCosts, type Range } from "@/lib/budget";
import { autoPlan, type DayPlan } from "@/lib/dayplan";
import { directionsUrl } from "@/lib/gmaps";
import { dateRange, inr, tripDayDate, tripDays } from "@/lib/format";
import { driveTime, roadKm } from "@/lib/geo";
import type { Leg } from "@/lib/kml";
import { isStay } from "@/lib/placekinds";
import { api } from "@/lib/places";
import { postLinks } from "@/lib/posts";
import { clockText, DAY_START_CHOICES, durationText, timeRange, type DayTimeline, type Gap, type Visit } from "@/lib/timeline";
import type { BudgetPartKey, BudgetTier, FoundPlace, OwnCost, Place, TravelMode, Trip, TripPlace } from "@/lib/types";
import { BudgetLines } from "./BudgetLines";
import { TripInGoogleMaps } from "./TripInGoogleMaps";

export type BudgetSettings = {
  tier: BudgetTier;
  travelMode: TravelMode | null;
  roomSharing: number;
  cap: number | null;
  startCity: string | null;
};

type Props = {
  trip: Trip;
  isAdmin: boolean;
  locked: boolean;
  hilly: boolean;
  memberCount: number;
  /** The trip's places with their numbers, as on the map. */
  shortlist: Numbered[];
  /** The places laid out by day, in visiting order (shared with the map), each day with its clock times. */
  plan: TimedPlan;
  onSetDays: (ids: string[], days: (number | null)[]) => Promise<void>;
  /** Fixes a day's order, first to last, or with null puts the day back in auto order. */
  onSetOrder: (day: number, ids: string[] | null) => Promise<void>;
  /** Puts every place that isn't on a day onto the day it fits best. */
  onFitLoose: () => Promise<void>;
  onSaveBudget: (next: BudgetSettings) => Promise<void>;
  /** How many people the budget is split between; null counts everyone in the trip room. */
  onSetGroupSize: (people: number | null) => Promise<void>;
  /** Uses the group's own amount for a line of the budget. */
  onSetOwnCost: (part: BudgetPartKey, own: OwnCost) => Promise<void>;
  /** When each day starts, in minutes after midnight. */
  onSetDayStart: (minutes: number) => Promise<void>;
  onLock: (locked: boolean) => Promise<void>;
  /** Takes a place off the trip for everyone (asks first). */
  onRemove: (tp: TripPlace) => void;
};

type Numbered = { tp: TripPlace; n: number };
export type TimedPlan = Omit<DayPlan<Numbered>, "days"> & {
  days: (DayPlan<Numbered>["days"][number] & { timeline: DayTimeline | null; legs: Leg[] })[];
};

// The starting city is looked up once per name and shared by every trip that uses it.
const cityLookups = new Map<string, Promise<FoundPlace | null>>();
function findCity(name: string): Promise<FoundPlace | null> {
  const key = name.trim().toLowerCase();
  if (!cityLookups.has(key)) {
    cityLookups.set(
      key,
      api<{ results: FoundPlace[] }>(`/api/places/search?q=${encodeURIComponent(key)}`)
        .then((body) => body.results[0] ?? null)
        .catch(() => {
          cityLookups.delete(key);
          return null;
        }),
    );
  }
  return cityLookups.get(key)!;
}

/** "Flight" → "flight", but "AC sleeper bus" keeps its capitals. */
const lowerFirst = (s: string) => (/^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));

export function PlanPanel(props: Props) {
  const { trip, isAdmin, locked, hilly, memberCount, shortlist, plan, onSetDays, onSetOrder, onFitLoose, onSaveBudget, onSetGroupSize, onSetOwnCost, onSetDayStart, onLock, onRemove } =
    props;
  const main = trip.main;
  const settings: BudgetSettings = {
    tier: trip.budget_tier,
    travelMode: trip.travel_mode,
    roomSharing: trip.room_sharing,
    cap: trip.budget_cap_inr,
    startCity: trip.start_city,
  };

  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [cityText, setCityText] = useState(trip.start_city ?? "");
  const [capText, setCapText] = useState(trip.budget_cap_inr ? String(trip.budget_cap_inr) : "");
  /** What's typed in the People going box, until it's saved (null shows the saved number). */
  const [peopleDraft, setPeopleDraft] = useState<string | null>(null);

  // Where the starting city is, for the travel cost.
  const [startSpot, setStartSpot] = useState<{ city: string; spot: FoundPlace | null } | null>(null);
  useEffect(() => {
    const city = trip.start_city;
    if (!city) return;
    let live = true;
    findCity(city).then((spot) => {
      if (live) setStartSpot({ city, spot });
    });
    return () => {
      live = false;
    };
  }, [trip.start_city]);
  const cityKnown = !!trip.start_city && startSpot?.city === trip.start_city;
  const start = cityKnown ? startSpot!.spot : null;

  // Days and what's on them.
  const datedDays = tripDays(trip.start_date, trip.end_date);
  const { dayCount, days, unplanned } = plan;

  // Budget, split between everyone going: the trip room's members unless the group set its own count.
  const people = trip.group_size ?? Math.max(1, memberCount);
  const localKm = days.reduce((s, d) => s + d.km, 0) + unplanned.reduce((s, { tp }) => s + roadKm(main, tp.place) * 2, 0);
  const budgetInput = {
    tier: settings.tier,
    travelMode: settings.travelMode,
    start,
    main,
    people,
    roomSharing: settings.roomSharing,
    days: dayCount,
    localKm,
    entryFees: shortlist.reduce((s, { tp }) => s + tp.place.avg_entry_inr, 0),
  };
  const own = trip.own_costs;
  const { total, parts } = withOwnCosts(estimate(budgetInput).parts, own, people);
  /** Every line is an amount the group typed, so there's one exact figure instead of a range. */
  const exact = total[0] === total[1];
  const gap = (n: number) => `${exact ? "" : "at least "}${inr(exact ? n : roundRupees(n))}`;
  const groupTotal: Range = [total[0] * people, total[1] * people];
  const cap = settings.cap;
  // With their own figure for travel, dropping a place doesn't change the total.
  const pricey = cap && total[1] > cap && !own.travel
    ? shortlist
        .map(({ tp }) => ({ tp, cost: placeCost(budgetInput, main, tp.place) }))
        .filter((x) => x.cost[1] >= 100)
        .sort((a, b) => b.cost[1] - a.cost[1])
        .slice(0, 3)
    : [];

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "That didn't save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const save = (change: Partial<BudgetSettings>) => run(() => onSaveBudget({ ...settings, ...change }));

  /** Saves the head count (null: count the trip room again). */
  const setPeople = (next: number | null) => run(() => onSetGroupSize(next));
  function savePeopleDraft() {
    if (peopleDraft === null) return;
    const n = Number(peopleDraft.replace(/[^\d]/g, ""));
    setPeopleDraft(null);
    if (!peopleDraft.trim() || !Number.isInteger(n) || n < 1 || n > 99) {
      return setProblem("Pick between 1 and 99 people going.");
    }
    if (n !== people) setPeople(n);
  }

  function saveTrip(e: FormEvent) {
    e.preventDefault();
    const capNumber = capText.trim() ? Number(capText.replace(/[^\d]/g, "")) : null;
    if (capNumber !== null && (capNumber < 500 || capNumber > 1_000_000)) {
      return setProblem("Set the cap between ₹500 and ₹10,00,000 per person, or leave it empty.");
    }
    save({ cap: capNumber, startCity: cityText.trim() || null });
  }

  function planForMe() {
    const anyPlanned = shortlist.some(({ tp }) => tp.day_no);
    if (anyPlanned && !window.confirm("Plan every place again? This replaces the days you have now.")) return;
    const plan = autoPlan(
      shortlist.map(({ tp }) => ({ id: tp.id, lat: tp.place.lat, lng: tp.place.lng })),
      dayCount,
      main,
    );
    const ids = shortlist.map(({ tp }) => tp.id);
    run(() => onSetDays(ids, ids.map((id) => plan.get(id) ?? null)));
  }

  function lock(next: boolean) {
    const ask = next
      ? "Lock the plan? Nobody can add or remove places or change days until you unlock it. Chat stays open."
      : "Unlock the plan so everyone can change it again?";
    if (window.confirm(ask)) run(() => onLock(next));
  }

  const shareText = [
    `${trip.name}: the plan`,
    [dateRange(trip.start_date, trip.end_date), trip.start_city ? `from ${trip.start_city}` : ""].filter(Boolean).join(", "),
    "",
    ...days.map(
      ({ day, stops, timeline }) =>
        `Day ${day}${trip.start_date ? ` (${tripDayDate(trip.start_date, day)})` : ""}: ${
          stops.length
            ? stops.map((s, i) => (timeline ? `${clockText(timeline.visits[i].arrive)} ${s.tp.place.name}` : s.tp.place.name)).join(", ")
            : "free day"
        }`,
    ),
    "",
    `About ${money(total)} per person${people > 1 ? `, ${money(groupTotal)} for all ${people}` : ""} (${TIERS[settings.tier].label.toLowerCase()}${settings.travelMode ? `, ${lowerFirst(TRAVEL[settings.travelMode])}` : ""})`,
    `${window.location.origin}/trips/${trip.id}`,
  ].join("\n");

  async function copyPlan() {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy the plan", shareText);
    }
  }

  const frozen = locked || busy;

  // Drag and drop. The day card under the pointer takes the place. Where the day's order matters
  // (its own day, or a day in a set order) it lands in the gap between places nearest the pointer,
  // shown by a line; a day in auto order, or the "not on a day" box, works out where it goes.
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<{ day: number | null; slot: number | null } | null>(null);
  const dayOf = (id: string) => days.find((d) => d.stops.some(({ tp }) => tp.id === id))?.day ?? null;

  /** Where on `day` the dragged place would land, counted among the day's other places; null when the day decides. */
  function slotFor(e: DragEvent<HTMLElement>, day: number | null, id: string): number | null {
    if (day === null || (!days[day - 1].manual && dayOf(id) !== day)) return null;
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>(".plan-stop")].filter((r) => r.dataset.id !== id);
    const i = rows.findIndex((r) => {
      const box = r.getBoundingClientRect();
      return e.clientY < box.top + box.height / 2;
    });
    return i < 0 ? rows.length : i;
  }

  function drop(id: string, day: number | null, slot: number | null) {
    setDragging(null);
    setDropAt(null);
    if (frozen) return;
    const from = dayOf(id);
    if (day === null) {
      if (from !== null) run(() => onSetDays([id], [null]));
      return;
    }
    if (slot === null) return run(() => onSetDays([id], [day]));
    const now = days[day - 1].stops.map(({ tp }) => tp.id);
    const next = now.filter((x) => x !== id);
    next.splice(slot, 0, id);
    if (from === day) {
      if (next.join() !== now.join()) run(() => onSetOrder(day, next));
      return;
    }
    run(async () => {
      await onSetDays([id], [day]);
      await onSetOrder(day, next);
    });
  }

  /** Lets a day card (or the "not on a day" box, with null) take a dropped place. */
  const dropZone = (day: number | null) =>
    frozen
      ? {}
      : {
          onDragOver: (e: DragEvent<HTMLElement>) => {
            if (!dragging) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            const slot = slotFor(e, day, dragging);
            setDropAt((cur) => (cur?.day === day && cur.slot === slot ? cur : { day, slot }));
          },
          onDragLeave: (e: DragEvent<HTMLElement>) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt((cur) => (cur?.day === day ? null : cur));
          },
          onDrop: (e: DragEvent<HTMLElement>) => {
            e.preventDefault();
            if (dragging) drop(dragging, day, slotFor(e, day, dragging));
          },
        };

  /** Makes a place draggable, and says whether the drop line sits just above or below it. */
  const dragRow = (tpId: string, day: number | null, dayIds: string[]): RowDrag | undefined => {
    if (frozen) return undefined;
    let line: RowDrag["line"] = null;
    if (dragging && dragging !== tpId && dropAt?.day === day && dropAt.slot !== null) {
      const others = dayIds.filter((x) => x !== dragging);
      const k = others.indexOf(tpId);
      if (k === dropAt.slot) line = "before";
      else if (k === others.length - 1 && dropAt.slot === others.length) line = "after";
    }
    return {
      dragging: dragging === tpId,
      line,
      onDragStart: (e) => {
        e.dataTransfer.setData("text/plain", tpId);
        e.dataTransfer.effectAllowed = "move";
        setDragging(tpId);
      },
      onDragEnd: () => {
        setDragging(null);
        setDropAt(null);
      },
    };
  };
  const dayClass = (day: number | null, extra = "") =>
    `plan-day${extra}${dragging && dropAt?.day === day && dropAt.slot === null ? " drop" : ""}`;

  return (
    <>
      {locked ? (
        <div className="notice" role="status">
          The plan is locked: places and days are frozen. Chat is still open.
          {isAdmin ? (
            <div className="opts">
              <button type="button" className="ghost" onClick={() => lock(false)} disabled={busy}>
                Unlock the plan
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {problem ? (
        <div className="notice err" role="alert">
          {problem}
        </div>
      ) : null}

      {/* Budget */}
      <section className="panel plan-budget" aria-labelledby="budget-h">
        <h2 id="budget-h">Budget per person</h2>
        <p className="plan-total">{money(total)}</p>
        {people > 1 ? (
          <p className="plan-group">
            {money(groupTotal)} for all {people} people
          </p>
        ) : null}
        {cap ? (
          <>
            <div className="meter" aria-hidden="true">
              <span
                className={total[1] > cap ? "over" : ""}
                style={{
                  left: `${Math.min(100, (total[0] / Math.max(cap, total[1])) * 100)}%`,
                  width: `${Math.max(2, ((total[1] - total[0]) / Math.max(cap, total[1])) * 100)}%`,
                }}
              />
              <i style={{ left: `${(cap / Math.max(cap, total[1])) * 100}%` }} />
            </div>
            <p className={total[1] > cap ? "plan-cap over" : "plan-cap"}>
              {total[0] > cap
                ? `Over the ${inr(cap)} cap by ${gap(total[0] - cap)}.`
                : total[1] > cap
                  ? `Could go over the ${inr(cap)} cap by up to ${inr(roundRupees(total[1] - cap))}.`
                  : `Within the ${inr(cap)} cap, with ${gap(cap - total[1])} to spare.`}
            </p>
          </>
        ) : (
          <p className="sub">No cap set. Add one below to see if the plan fits.</p>
        )}

        {pricey.length ? (
          <p className="sub">
            Costliest to reach:{" "}
            {pricey.map(({ tp, cost }, i) => (
              <span key={tp.id}>
                {i ? "; " : ""}
                {tp.place.name} (+{money(cost)} each)
              </span>
            ))}
            .
          </p>
        ) : null}

        <BudgetLines parts={parts} people={people} locked={locked} onSetOwnCost={onSetOwnCost} />

        <fieldset className="plan-settings" disabled={frozen}>
          <legend className="sr-only">Budget settings</legend>
          <div className="plan-people">
            <span id="people-going">People going</span>
            <div className="plan-people-row">
              <div className="stepper" role="group" aria-labelledby="people-going">
                <button type="button" aria-label="One person fewer" onClick={() => setPeople(people - 1)} disabled={people <= 1}>
                  −
                </button>
                <input
                  aria-labelledby="people-going"
                  inputMode="numeric"
                  maxLength={2}
                  value={peopleDraft ?? String(people)}
                  onChange={(e) => setPeopleDraft(e.target.value)}
                  onBlur={savePeopleDraft}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") savePeopleDraft();
                  }}
                />
                <button type="button" aria-label="One more person" onClick={() => setPeople(people + 1)} disabled={people >= 99}>
                  +
                </button>
              </div>
              <p className="sub">
                {trip.group_size === null ? (
                  <>
                    Everyone in the trip room ({memberCount}). Change it if friends without the app are coming too.
                  </>
                ) : (
                  <>
                    {memberCount} in the trip room.{" "}
                    {trip.group_size !== memberCount ? (
                      <button type="button" className="plan-reset" onClick={() => setPeople(null)}>
                        Count the trip room instead
                      </button>
                    ) : null}
                  </>
                )}
              </p>
            </div>
          </div>
          <div className="chips" role="group" aria-label="Style">
            {(Object.keys(TIERS) as BudgetTier[]).map((t) => (
              <button key={t} type="button" aria-pressed={settings.tier === t} onClick={() => save({ tier: t })}>
                {TIERS[t].label}
              </button>
            ))}
          </div>
          <div className="plan-row">
            <label className="field">
              Travelling by
              <select
                value={settings.travelMode ?? ""}
                onChange={(e) => save({ travelMode: (e.target.value || null) as TravelMode | null })}
              >
                <option value="">Not decided</option>
                {(Object.keys(TRAVEL) as TravelMode[]).map((m) => (
                  <option key={m} value={m}>
                    {TRAVEL[m]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              People per room
              <select value={settings.roomSharing} onChange={(e) => save({ roomSharing: Number(e.target.value) })}>
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <form className="plan-row" onSubmit={saveTrip}>
            <label className="field">
              Starting from
              <input value={cityText} onChange={(e) => setCityText(e.target.value)} placeholder="Delhi" maxLength={60} />
            </label>
            <label className="field">
              Cap per person (₹)
              <input value={capText} onChange={(e) => setCapText(e.target.value)} inputMode="numeric" placeholder="15000" />
            </label>
            <button
              className="btn"
              disabled={frozen || ((cityText.trim() || null) === settings.startCity && capText === (settings.cap ? String(settings.cap) : ""))}
            >
              Save
            </button>
          </form>
          {trip.start_city && cityKnown && !start ? (
            <p className="sub">Couldn&apos;t find {trip.start_city} on the map, so travel isn&apos;t counted. Try the city&apos;s full name.</p>
          ) : trip.start_city && !cityKnown ? (
            <p className="sub">Finding {trip.start_city} on the map…</p>
          ) : null}
        </fieldset>
        <p className="small">
          Rough figures for {people} {people === 1 ? "person" : "people"} over {dayCount} days
          {datedDays ? "" : " (no trip dates yet, so 3 days is assumed)"}, from typical {TIERS[settings.tier].label.toLowerCase()} prices. Rooms, cars and cabs are counted for the whole group and split evenly. Self-drive uses as few cars as fit everyone, up to eight people in one; hired rides are one cab for up to six and 12-seat tempo travellers beyond. Not live fares, so use Edit to put in your own figure for any line.
        </p>
      </section>

      {/* Days */}
      <section aria-labelledby="days-h">
        <div className="plan-head">
          <h2 id="days-h">Day by day</h2>
          {!locked && shortlist.length ? (
            <button type="button" className="ghost" onClick={planForMe} disabled={busy}>
              Plan days for me
            </button>
          ) : null}
        </div>
        {!locked && shortlist.length ? (
          <p className="sub plan-howto">
            Drag a place onto another day to move it, or up and down its day to change the order. On a phone, use its
            day menu and the arrows.
          </p>
        ) : null}
        {shortlist.length ? (
          <label className="plan-start">
            Days start at
            <select value={trip.day_start} disabled={frozen} onChange={(e) => run(() => onSetDayStart(Number(e.target.value)))}>
              {[...new Set([...DAY_START_CHOICES, trip.day_start])]
                .sort((a, b) => a - b)
                .map((m) => (
                  <option key={m} value={m}>
                    {clockText(m)}
                  </option>
                ))}
            </select>
          </label>
        ) : null}

        {shortlist.length === 0 ? (
          <div className="empty">No places yet. Add some in Explore, then plan the days here.</div>
        ) : (
          <>
            {days.map(({ day, stops, km, saveKm, manual, from, colour, timeline }) => {
              const ids = stops.map(({ tp }) => tp.id);
              const swap = (i: number, j: number) => {
                const next = [...ids];
                [next[i], next[j]] = [next[j], next[i]];
                run(() => onSetOrder(day, next));
              };
              return (
                <div
                  key={day}
                  className={dayClass(day)}
                  style={{ borderLeftColor: stops.length ? colour : undefined }}
                  {...dropZone(day)}
                >
                  <div className="plan-day-head">
                    <h3>
                      Day {day}
                      {trip.start_date ? <span className="sub"> · {tripDayDate(trip.start_date, day)}</span> : null}
                    </h3>
                    {stops.length > 1 ? (
                      <label className="switch">
                        <input
                          type="checkbox"
                          role="switch"
                          checked={!manual}
                          disabled={frozen}
                          onChange={(e) => run(() => onSetOrder(day, e.target.checked ? null : ids))}
                        />
                        Auto order
                      </label>
                    ) : null}
                  </div>
                  <p className="sub">
                    {daySummary(stops.length, km, from?.tp.place.name ?? null, timeline ? durationText(timeline.driveMinutes) : driveTime(km, hilly))}
                    {manual && saveKm >= 2 ? ` · Auto order would save about ${saveKm} km` : null}
                  </p>
                  {timeline ? (
                    <p className="plan-times">
                      {from ? `Leave ${from.tp.place.name} at ${clockText(timeline.start)}` : `Start at ${clockText(timeline.start)}`}
                      {` · done around ${clockText(timeline.end)}`}
                      {timeline.sunset !== null ? ` · sunset about ${clockText(timeline.sunset)}` : ""}
                    </p>
                  ) : null}
                  {timeline?.warnings.map((w) => (
                    <p key={w} className="plan-warn">
                      {w}
                    </p>
                  ))}
                  {stops.map(({ tp, n }, i) => (
                    <div key={tp.id} className="plan-slot">
                      {timeline?.before[i].map((gap) => <GapLine key={`${gap.kind}:${gap.start}`} gap={gap} />)}
                      <StopRow
                        tp={tp}
                        main={main}
                        n={n}
                        dayCount={dayCount}
                        disabled={frozen}
                        onMove={(d) => run(() => onSetDays([tp.id], [d]))}
                        drag={dragRow(tp.id, day, ids)}
                        onEarlier={stops.length > 1 ? (i > 0 ? () => swap(i, i - 1) : null) : undefined}
                        onLater={stops.length > 1 ? (i < stops.length - 1 ? () => swap(i, i + 1) : null) : undefined}
                        visit={timeline?.visits[i]}
                        sunset={timeline?.sunset ?? null}
                        onRemove={locked ? undefined : () => onRemove(tp)}
                      />
                    </div>
                  ))}
                  {stops.length ? (
                    <a
                      className="ghost plan-maps"
                      href={directionsUrl(stops.map(({ tp }) => tp.place))}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open Day {day} in Google Maps
                    </a>
                  ) : null}
                </div>
              );
            })}
            {unplanned.length ? (
              <div className={dayClass(null, " unplanned")} {...dropZone(null)}>
                <div className="plan-day-head">
                  <h3>Not on a day yet</h3>
                  {!locked ? (
                    <button type="button" className="btn" onClick={() => run(onFitLoose)} disabled={frozen}>
                      Put {unplanned.length === 1 ? "it" : "them"} on days
                    </button>
                  ) : null}
                </div>
                <p className="sub">Each goes on the day where it adds the least driving. Days already planned stay as they are.</p>
                {unplanned.map(({ tp, n }) => (
                  <StopRow
                    key={tp.id}
                    tp={tp}
                    main={main}
                    n={n}
                    dayCount={dayCount}
                    disabled={frozen}
                    onMove={(d) => run(() => onSetDays([tp.id], [d]))}
                    drag={dragRow(tp.id, null, [])}
                    onRemove={locked ? undefined : () => onRemove(tp)}
                  />
                ))}
              </div>
            ) : null}
          </>
        )}
        {shortlist.length ? (
          <p className="small">
            Clock times are rough: about 1 h at a temple, 1.5 h at a waterfall or fort, 2.5 h at a beach and so on, an
            hour for lunch, and each drive at the slower of the road estimate and about {hilly ? 28 : 40} km/h.
            {trip.start_date ? " Sunset is worked out for each day's date and place." : " Add trip dates to see sunset times."}
          </p>
        ) : null}
      </section>

      {shortlist.length ? <TripInGoogleMaps trip={trip} plan={plan} /> : null}

      {/* Share and lock */}
      <section className="plan-actions">
        <button type="button" className="ghost" onClick={copyPlan} aria-live="polite">
          {copied ? "Plan copied" : "Copy the plan"}
        </button>
        <a className="ghost" href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noopener noreferrer">
          Share the plan on WhatsApp
        </a>
        {isAdmin && !locked ? (
          <button type="button" className="btn" onClick={() => lock(true)} disabled={busy}>
            Lock the plan
          </button>
        ) : null}
      </section>
      {!isAdmin && !locked ? <p className="small">The trip&apos;s admin locks the plan when everyone agrees.</p> : null}
    </>
  );
}

/** What a day's driving looks like: from where it starts (the day before's last place), or a free day. */
function daySummary(places: number, km: number, fromName: string | null, onRoad: string): string {
  if (!places) return fromName ? `A free day around ${fromName}` : "A free day, or for getting there";
  if (fromName) return `About ${km} km from ${fromName}, ${onRoad} on the road`;
  if (places === 1) return "The trip starts here";
  return `Starts here · about ${km} km between these places, ${onRoad} on the road`;
}

/** A drive or lunch break between two places in a day's timeline. */
function GapLine({ gap }: { gap: Gap }) {
  if (gap.kind === "lunch") {
    return (
      <div className="plan-gap">
        <span className="plan-clock">{timeRange(gap.start, gap.end)}</span> Lunch break
      </div>
    );
  }
  const minutes = gap.end - gap.start - (gap.lunchOnWay ? 60 : 0);
  return (
    <div className="plan-gap">
      <span className="plan-clock">{timeRange(gap.start, gap.end)}</span> Drive about {durationText(minutes)}, {Math.round(gap.km)} km
      {gap.lunchOnWay ? ", with a lunch stop on the way" : ""}
    </div>
  );
}

type RowDrag = {
  dragging: boolean;
  /** The place being dragged would land just above or just below this one. */
  line: "before" | "after" | null;
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
};

/**
 * One place on a day: its number from the map, buttons to visit it earlier or later (left out where
 * order doesn't matter; null when it's already first or last), which day it's on, and links for
 * directions, reviews, what people post, and to remove it. While the plan is open it can be dragged to another day or another
 * spot on its day.
 */
function StopRow({
  tp,
  main,
  n,
  dayCount,
  disabled,
  onMove,
  drag,
  onEarlier,
  onLater,
  visit,
  sunset = null,
  onRemove,
}: {
  tp: TripPlace;
  main: Place;
  n: number;
  dayCount: number;
  disabled: boolean;
  onMove: (day: number | null) => void;
  drag?: RowDrag;
  onEarlier?: (() => void) | null;
  onLater?: (() => void) | null;
  /** When you'd be here, on a planned day. */
  visit?: Visit;
  sunset?: number | null;
  /** Left out while the plan is locked. */
  onRemove?: () => void;
}) {
  const day = tp.day_no && tp.day_no <= dayCount ? tp.day_no : null;
  const ordered = onEarlier !== undefined;
  const [reviews, setReviews] = useState(false);
  const classes = ["plan-stop", ordered && "ordered", drag?.dragging && "dragging", drag?.line && `drop-${drag.line}`];
  return (
    <div
      className={classes.filter(Boolean).join(" ")}
      data-id={tp.id}
      draggable={!!drag}
      title={drag ? `Drag ${tp.place.name} to another day or spot` : undefined}
      onDragStart={drag?.onDragStart}
      onDragEnd={drag?.onDragEnd}
    >
      <span className="num">{n}</span>
      <div>
        <strong>{tp.place.name}</strong>
        <div className="sub">
          {tp.place.type}
          {visit ? (
            <>
              {" · "}
              {isStay(tp.place.type) ? (
                <span className="plan-clock">check in about {clockText(visit.arrive)}</span>
              ) : (
                <span className="plan-clock">{timeRange(visit.arrive, visit.leave)}</span>
              )}
              {visit.lunch ? ", with lunch here" : ""}
            </>
          ) : null}
        </div>
        {visit?.dark && sunset !== null ? (
          <div className="plan-warn">
            {visit.dark === "after"
              ? `Dark by then: sunset is about ${clockText(sunset)}. Go earlier to see it in daylight.`
              : `Sunset is about ${clockText(sunset)}, before you'd finish here.`}
          </div>
        ) : null}
        <div className="plan-links">
          <a href={directionsUrl([tp.place])} target="_blank" rel="noopener noreferrer" aria-label={`Directions to ${tp.place.name} in Google Maps`}>
            Directions
          </a>
          {tp.place.type === "Pinned spot" ? null : (
            <>
              <button
                type="button"
                aria-expanded={reviews}
                aria-controls={`plan-reviews-${tp.id}`}
                aria-label={`${reviews ? "Hide reviews" : "Reviews"} of ${tp.place.name}`}
                onClick={() => setReviews(!reviews)}
              >
                {reviews ? "Hide reviews" : "Reviews"}
              </button>
              {postLinks(tp.place, main).map((l) => (
                <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer" aria-label={`${tp.place.name} on ${l.label}`}>
                  {l.label}
                </a>
              ))}
            </>
          )}
          {onRemove ? (
            <button type="button" className="danger" onClick={onRemove} disabled={disabled} aria-label={`Remove ${tp.place.name} from the trip`}>
              Remove
            </button>
          ) : null}
        </div>
      </div>
      {ordered ? (
        <div className="plan-order">
          <button type="button" aria-label={`Visit ${tp.place.name} earlier`} disabled={disabled || !onEarlier} onClick={onEarlier ?? undefined}>
            ↑
          </button>
          <button type="button" aria-label={`Visit ${tp.place.name} later`} disabled={disabled || !onLater} onClick={onLater ?? undefined}>
            ↓
          </button>
        </div>
      ) : null}
      <select
        aria-label={`Day for ${tp.place.name}`}
        value={day ?? ""}
        disabled={disabled}
        onChange={(e) => onMove(e.target.value ? Number(e.target.value) : null)}
      >
        <option value="">No day</option>
        {Array.from({ length: dayCount }, (_, i) => (
          <option key={i + 1} value={i + 1}>
            Day {i + 1}
          </option>
        ))}
      </select>
      {reviews ? (
        <PlaceReviews id={`plan-reviews-${tp.id}`} spot={tp.place} near={[tp.place.district, tp.place.state]} />
      ) : null}
    </div>
  );
}
