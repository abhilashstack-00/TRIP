"use client";

import { useEffect, useState, type FormEvent } from "react";
import { estimate, placeCost, roundRupees, TIERS, TRAVEL, type Range } from "@/lib/budget";
import { autoPlan, loopKm, visitOrder } from "@/lib/dayplan";
import { dateRange, inr, tripDayDate, tripDays } from "@/lib/format";
import { driveTime, roadKm } from "@/lib/geo";
import { api } from "@/lib/places";
import type { BudgetTier, FoundPlace, TravelMode, Trip, TripPlace } from "@/lib/types";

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
  /** Shortlisted places with their numbers from the Places list. */
  shortlist: { tp: TripPlace; n: number }[];
  onSetDays: (ids: string[], days: (number | null)[]) => Promise<void>;
  onSaveBudget: (next: BudgetSettings) => Promise<void>;
  onLock: (locked: boolean) => Promise<void>;
};

/** Days assumed when the trip has no dates yet. */
const DEFAULT_DAYS = 3;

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

const money = (r: Range) => (roundRupees(r[0]) === roundRupees(r[1]) ? inr(roundRupees(r[0])) : `${inr(roundRupees(r[0]))} to ${inr(roundRupees(r[1]))}`);

export function PlanPanel(props: Props) {
  const { trip, isAdmin, locked, hilly, memberCount, shortlist, onSetDays, onSaveBudget, onLock } = props;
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
  const highestDay = Math.max(0, ...shortlist.map(({ tp }) => tp.day_no ?? 0));
  const dayCount = Math.min(30, datedDays ?? Math.max(DEFAULT_DAYS, highestDay));
  const onDay = (d: number) =>
    visitOrder(
      main,
      shortlist.filter(({ tp }) => tp.day_no === d).map((s) => ({ ...s, lat: s.tp.place.lat, lng: s.tp.place.lng })),
    );
  const days = Array.from({ length: dayCount }, (_, i) => {
    const stops = onDay(i + 1);
    return { day: i + 1, stops, km: loopKm(main, stops) };
  });
  const unplanned = shortlist.filter(({ tp }) => !tp.day_no || tp.day_no > dayCount);

  // Budget.
  const localKm = days.reduce((s, d) => s + d.km, 0) + unplanned.reduce((s, { tp }) => s + roadKm(main, tp.place) * 2, 0);
  const budgetInput = {
    tier: settings.tier,
    travelMode: settings.travelMode,
    start,
    main,
    people: Math.max(1, memberCount),
    roomSharing: settings.roomSharing,
    days: dayCount,
    localKm,
    entryFees: shortlist.reduce((s, { tp }) => s + tp.place.avg_entry_inr, 0),
  };
  const { total, parts } = estimate(budgetInput);
  const cap = settings.cap;
  const pricey = cap && total[1] > cap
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
    if (anyPlanned && !window.confirm("Plan every shortlisted place again? This replaces the days you have now.")) return;
    const plan = autoPlan(
      main,
      shortlist.map(({ tp }) => ({ id: tp.id, lat: tp.place.lat, lng: tp.place.lng })),
      dayCount,
    );
    const ids = shortlist.map(({ tp }) => tp.id);
    run(() => onSetDays(ids, ids.map((id) => plan.get(id) ?? null)));
  }

  function lock(next: boolean) {
    const ask = next
      ? "Lock the plan? Nobody can add places, vote or change days until you unlock it. Chat stays open."
      : "Unlock the plan so everyone can change it again?";
    if (window.confirm(ask)) run(() => onLock(next));
  }

  const shareText = [
    `${trip.name}: the plan`,
    [dateRange(trip.start_date, trip.end_date), trip.start_city ? `from ${trip.start_city}` : ""].filter(Boolean).join(", "),
    "",
    ...days.map(
      ({ day, stops }) =>
        `Day ${day}${trip.start_date ? ` (${tripDayDate(trip.start_date, day)})` : ""}: ${stops.length ? stops.map((s) => s.tp.place.name).join(", ") : "free day"}`,
    ),
    "",
    `About ${money(total)} per person (${TIERS[settings.tier].label.toLowerCase()}${settings.travelMode ? `, ${lowerFirst(TRAVEL[settings.travelMode])}` : ""})`,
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

  return (
    <>
      {locked ? (
        <div className="notice" role="status">
          The plan is locked: places, votes and days are frozen. Chat is still open.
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
                ? `Over the ${inr(cap)} cap by at least ${inr(roundRupees(total[0] - cap))}.`
                : total[1] > cap
                  ? `Could go over the ${inr(cap)} cap by up to ${inr(roundRupees(total[1] - cap))}.`
                  : `Within the ${inr(cap)} cap, with at least ${inr(roundRupees(cap - total[1]))} to spare.`}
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

        <dl className="plan-parts">
          {parts.map((p) => (
            <div key={p.key}>
              <dt>
                {p.label}
                <span className="sub">{p.note}</span>
              </dt>
              <dd>{p.range[1] ? money(p.range) : "–"}</dd>
            </div>
          ))}
        </dl>

        <fieldset className="plan-settings" disabled={frozen}>
          <legend className="sr-only">Budget settings</legend>
          <div className="chips" role="group" aria-label="Style">
            {(Object.keys(TIERS) as BudgetTier[]).map((t) => (
              <button key={t} type="button" aria-pressed={settings.tier === t} onClick={() => save({ tier: t })}>
                {TIERS[t].label}
              </button>
            ))}
          </div>
          <div className="plan-row">
            <label className="field">
              Getting there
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
          Rough figures for {Math.max(1, memberCount)} {memberCount === 1 ? "person" : "people"} over {dayCount} days
          {datedDays ? "" : " (no trip dates yet, so 3 days is assumed)"}, from typical {TIERS[settings.tier].label.toLowerCase()} prices. Not live fares.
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

        {shortlist.length === 0 ? (
          <div className="empty">Nothing on the shortlist yet. Vote places up in the Places tab, then plan the days here.</div>
        ) : (
          <>
            {days.map(({ day, stops, km }) => (
              <div key={day} className="plan-day">
                <h3>
                  Day {day}
                  {trip.start_date ? <span className="sub"> · {tripDayDate(trip.start_date, day)}</span> : null}
                </h3>
                <p className="sub">
                  {stops.length ? `About ${km} km round trip, ${driveTime(km, hilly)} on the road` : `In and around ${main.name}, or a free day`}
                </p>
                {stops.map(({ tp, n }) => (
                  <StopRow key={tp.id} tp={tp} n={n} dayCount={dayCount} disabled={frozen} onMove={(d) => run(() => onSetDays([tp.id], [d]))} />
                ))}
              </div>
            ))}
            {unplanned.length ? (
              <div className="plan-day unplanned">
                <h3>Not on a day yet</h3>
                {unplanned.map(({ tp, n }) => (
                  <StopRow key={tp.id} tp={tp} n={n} dayCount={dayCount} disabled={frozen} onMove={(d) => run(() => onSetDays([tp.id], [d]))} />
                ))}
              </div>
            ) : null}
          </>
        )}
      </section>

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

function StopRow({
  tp,
  n,
  dayCount,
  disabled,
  onMove,
}: {
  tp: TripPlace;
  n: number;
  dayCount: number;
  disabled: boolean;
  onMove: (day: number | null) => void;
}) {
  const day = tp.day_no && tp.day_no <= dayCount ? tp.day_no : null;
  return (
    <div className="plan-stop">
      <span className="num">{n}</span>
      <div>
        <strong>{tp.place.name}</strong>
        <div className="sub">{tp.place.type}</div>
      </div>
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
    </div>
  );
}
