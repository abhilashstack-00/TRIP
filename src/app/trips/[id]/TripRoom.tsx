"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { browser } from "react-dom";
import { Flags } from "@/components/Flags";
import { TopBar } from "@/components/TopBar";
import type { GemArea, MapDot, MapRoute, Spot } from "@/components/TripMap";
import { PLACE_COLUMNS } from "@/lib/columns";
import { errorText, supabase } from "@/lib/supabase";
import { useMe } from "@/lib/session";
import { Waiting } from "@/components/Waiting";
import { autoPlan, fitIntoDays, planDays } from "@/lib/dayplan";
import { directionsUrl } from "@/lib/gmaps";
import { dateRange, inr, tripDays } from "@/lib/format";
import { filterGems, useGems, useSpots, type GemFilter } from "@/lib/gems";
import { isHilly, roadKm, straightKm } from "@/lib/geo";
import { EXPLORE_KINDS, type ExploreKind } from "@/lib/placekinds";
import { api, saveGem, savePlace } from "@/lib/places";
import { roadFor, useRoads } from "@/lib/roads";
import { DAY_START_DEFAULT, dayDate, dayTimeline, sunTimes } from "@/lib/timeline";
import type { BudgetPartKey, FoundPlace, Gem, Member, Message, NearbySpot, OwnCost, Place, PlaceSource, Profile, Trip, TripPlace } from "@/lib/types";
import { ChatPanel } from "./ChatPanel";
import { ExplorePanel } from "./ExplorePanel";
import { PlanPanel, type BudgetSettings } from "./PlanPanel";
import { InviteBar } from "./InviteBar";

const LOCKED = "The plan is locked. Ask the admin to unlock it first.";

const TripMap = dynamic(() => import("@/components/TripMap"), {
  ssr: false,
  loading: () => <div className="mapbox" aria-hidden="true" />,
});

export type RoomPerson = { id: string; name: string; index: number; role: Member["role"] };

export function TripRoom({ id }: { id: string }) {
  use(browser("The trip room needs your sign-in."));
  const me = useMe();
  const router = useRouter();

  const [trip, setTrip] = useState<Trip | null | undefined>(undefined);
  const [members, setMembers] = useState<Member[]>([]);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [tripPlaces, setTripPlaces] = useState<TripPlace[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [tab, setTab] = useState<"chat" | "explore" | "plan">("chat");
  /** A day picked in the map legend, shown on its own. */
  const [focusDay, setFocusDay] = useState<number | null>(null);
  const [gemCentre, setGemCentre] = useState<Spot | null>(null);
  const [gemRadius, setGemRadius] = useState(40);
  /** What Explore is showing: sights, or stays, cafes or restaurants (with their own, smaller circle). */
  const [exploreKind, setExploreKind] = useState<ExploreKind>("sights");
  const [nearRadius, setNearRadius] = useState(5);
  const [gemFilter, setGemFilter] = useState<GemFilter>({ group: "all", mode: "famous" });
  const [error, setError] = useState<string | null>(null);

  const userId = me.status === "in" ? me.session.user.id : null;
  const needsLogin = me.status === "out" || (me.status === "in" && !me.profile.name);

  useEffect(() => {
    if (needsLogin) router.replace(`/login?next=${encodeURIComponent(`/trips/${id}`)}`);
  }, [needsLogin, id, router]);

  // Loaders, also used to refresh after realtime events.
  const loadMembers = useCallback(async () => {
    const sb = supabase();
    const { data, error } = await sb.from("trip_members").select("*").eq("trip_id", id).order("joined_at");
    if (error) return setError(errorText(error));
    setMembers(data as Member[]);
    const ids = (data as Member[]).map((m) => m.user_id);
    if (ids.length) {
      const res = await sb.from("profiles").select("id, name").in("id", ids);
      if (res.data) setProfiles(Object.fromEntries((res.data as Profile[]).map((p) => [p.id, p])));
    }
  }, [id]);

  const loadPlaces = useCallback(async () => {
    const { data, error } = await supabase()
      .from("trip_places")
      .select(`*, place:places(${PLACE_COLUMNS})`)
      .eq("trip_id", id)
      .order("created_at");
    if (error) {
      setError(errorText(error));
      return null;
    }
    setTripPlaces(data as TripPlace[]);
    return data as TripPlace[];
  }, [id]);

  const loadMessages = useCallback(async () => {
    const { data, error } = await supabase()
      .from("messages")
      .select("*")
      .eq("trip_id", id)
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) return setError(errorText(error));
    setMessages((data as Message[]).reverse());
  }, [id]);

  const fetchTrip = useCallback(
    () =>
      supabase()
        .from("trips")
        .select(`*, main:places!trips_main_place_id_fkey(${PLACE_COLUMNS})`)
        .eq("id", id)
        .maybeSingle(),
    [id],
  );

  const loadTrip = useCallback(async () => {
    const { data, error } = await fetchTrip();
    if (error) return setError(errorText(error));
    if (data) setTrip(data as Trip);
  }, [fetchTrip]);

  // First load.
  useEffect(() => {
    if (!userId) return;
    let live = true;
    (async () => {
      const { data, error } = await fetchTrip();
      if (!live) return;
      if (error && error.code !== "22P02") return setError(errorText(error));
      setTrip((data as Trip | null) ?? null);
      if (data) await Promise.all([loadMembers(), loadPlaces(), loadMessages()]);
    })();
    return () => {
      live = false;
    };
  }, [id, userId, fetchTrip, loadMembers, loadPlaces, loadMessages]);

  // Live updates: chat, places, members, and the trip's budget settings and lock.
  const placeIds = useRef(new Set<string>());
  useEffect(() => {
    placeIds.current = new Set(tripPlaces.map((tp) => tp.id));
  }, [tripPlaces]);

  const tripFound = !!trip;
  useEffect(() => {
    if (!userId || !tripFound) return;
    const sb = supabase();
    const filter = `trip_id=eq.${id}`;
    const channel = sb
      .channel(`trip-${id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter }, (p) => {
        const m = p.new as Message;
        setMessages((list) => (list.some((x) => x.id === m.id) ? list : [...list, m]));
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "trip_places", filter }, () => loadPlaces())
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "trip_places", filter }, () => loadPlaces())
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "trip_places" }, (p) => {
        if (placeIds.current.has((p.old as Partial<TripPlace>).id ?? "")) {
          loadPlaces();
          loadMessages();
        }
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "trip_members", filter }, () => loadMembers())
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "trip_members" }, (p) => {
        if ((p.old as Partial<Member>).trip_id === id) loadMembers();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "trips", filter: `id=eq.${id}` }, () => loadTrip())
      .subscribe();
    return () => {
      sb.removeChannel(channel);
    };
  }, [id, userId, tripFound, loadTrip, loadMembers, loadPlaces, loadMessages]);

  const locked = trip?.status === "locked";

  const people = useMemo<Record<string, RoomPerson>>(
    () =>
      Object.fromEntries(
        members.map((m, i) => [m.user_id, { id: m.user_id, name: profiles[m.user_id]?.name ?? "Friend", index: i, role: m.role }]),
      ),
    [members, profiles],
  );

  async function addPlace(place: Place, source: PlaceSource = "name", note?: string) {
    if (!trip) return;
    if (locked) throw new Error(LOCKED);
    if (place.id === trip.main_place_id) throw new Error(`${place.name} is the trip's main destination already.`);
    if (tripPlaces.some((tp) => tp.place_id === place.id)) throw new Error(`${place.name} is already on the list.`);
    const { data: added, error } = await supabase()
      .from("trip_places")
      .insert({ trip_id: id, place_id: place.id, source, note: note ?? null })
      .select("id")
      .single();
    if (error) throw error;
    const fresh = await loadPlaces();
    // Straight onto the day it fits best, so its route and order show up at once.
    if (fresh && added) {
      try {
        await fitLoose(fresh, [added.id]);
      } catch (err) {
        setError(`${place.name} is on the trip, but couldn't go on a day: ${errorText(err)}`);
      }
    }
  }

  /**
   * Puts places that aren't on a day onto the day where each adds the least driving (all of them,
   * or just `only`). With nothing on a day yet, it plans every day from scratch instead.
   */
  async function fitLoose(list: TripPlace[], only?: string[]) {
    if (!trip || trip.status === "locked") return;
    const onTrip = list.filter((tp) => tp.status !== "dropped");
    const { dayCount } = planDays(onTrip.map((tp) => ({ tp })), tripDays(trip.start_date, trip.end_date));
    const spot = (tp: TripPlace) => ({ id: tp.id, lat: tp.place.lat, lng: tp.place.lng });
    const placed = onTrip
      .filter((tp) => tp.day_no && tp.day_no <= dayCount)
      .map((tp) => ({ ...spot(tp), day: tp.day_no!, stopNo: tp.stop_no }));
    const loose = onTrip.filter((tp) => (!tp.day_no || tp.day_no > dayCount) && (!only || only.includes(tp.id))).map(spot);
    const fit = placed.length || only ? fitIntoDays(placed, loose, dayCount) : autoPlan(loose, dayCount, trip.main);
    const ids = [...fit.keys()];
    if (ids.length) await setDays(ids, ids.map((placeId) => fit.get(placeId)!));
  }

  // Map taps and Explore.
  const lookupSpot = useCallback(
    (lat: number, lng: number) =>
      api<{ place: FoundPlace }>(`/api/places/reverse?lat=${lat.toFixed(5)}&lng=${lng.toFixed(5)}`).then((b) => b.place),
    [],
  );

  async function addSpot(found: FoundPlace) {
    await addPlace(await savePlace(found), "map");
  }

  async function addGem(gem: Gem) {
    await addPlace(await saveGem(gem), "gem");
  }

  /** A hotel, cafe or restaurant from Explore. */
  async function addNearby(spot: NearbySpot) {
    const { id: osm_id, name, type, state, district, lat, lng } = spot;
    await addPlace(await savePlace({ osm_id, name, label: name, type, state, district, lat, lng }), "map");
  }

  function exploreNear(spot: Spot) {
    setGemCentre(spot);
    setTab("explore");
  }

  const sights = exploreKind === "sights";
  const exploreArea: GemArea | null =
    trip && tab === "explore"
      ? { ...(gemCentre ?? { name: trip.main.name, lat: trip.main.lat, lng: trip.main.lng }), radiusKm: sights ? gemRadius : nearRadius }
      : null;
  const gemState = useGems(sights ? exploreArea : null);
  const spotState = useSpots(sights ? "stays" : exploreKind, sights ? null : exploreArea);

  /** On the trip already: the same Wikidata place, or a place with the same name close by. */
  const onTrip = useCallback(
    (p: { name: string; lat: number; lng: number; wikidataId?: string }) =>
      tripPlaces.some(
        (tp) =>
          (!!p.wikidataId && tp.place.wikidata_id === p.wikidataId) ||
          (tp.place.name.toLowerCase() === p.name.toLowerCase() && straightKm(tp.place, p) < 3),
      ),
    [tripPlaces],
  );

  async function removePlace(tp: TripPlace) {
    if (locked) return setError(LOCKED);
    if (!window.confirm(`Remove ${tp.place.name} from the trip for everyone?`)) return;
    const { error, count } = await supabase().from("trip_places").delete({ count: "exact" }).eq("id", tp.id);
    if (error) return setError(errorText(error));
    if (count === 0) setError(`${tp.place.name} couldn't be removed. Reload and try again.`);
    await Promise.all([loadPlaces(), loadMessages()]);
  }

  // Day plan, budget and lock. Errors are thrown for PlanPanel to show next to what failed.
  async function setDays(ids: string[], days: (number | null)[]) {
    const next = new Map(ids.map((placeId, i) => [placeId, days[i]]));
    setTripPlaces((list) =>
      list.map((tp) => (next.has(tp.id) ? { ...tp, day_no: next.get(tp.id) ?? null, stop_no: null } : tp)),
    );
    const { error } = await supabase().rpc("set_trip_place_days", { p_trip: id, p_ids: ids, p_days: days });
    if (error) {
      await loadPlaces();
      throw new Error(errorText(error));
    }
  }

  async function setOrder(day: number, ids: string[] | null) {
    const at = new Map((ids ?? []).map((placeId, i) => [placeId, i + 1]));
    setTripPlaces((list) => list.map((tp) => (tp.day_no === day ? { ...tp, stop_no: at.get(tp.id) ?? null } : tp)));
    const { error } = await supabase().rpc("set_trip_day_order", { p_trip: id, p_day: day, p_ids: ids ?? [] });
    if (error) {
      await loadPlaces();
      throw new Error(errorText(error));
    }
  }

  async function setDayStart(minutes: number) {
    setTrip((t) => (t ? { ...t, day_start: minutes } : t));
    const { error } = await supabase().rpc("set_trip_day_start", { p_trip: id, p_minutes: minutes });
    if (error) {
      await loadTrip();
      throw new Error(errorText(error));
    }
  }

  /** How many people the budget is split between; null goes back to counting the trip room. */
  async function setGroupSize(people: number | null) {
    setTrip((t) => (t ? { ...t, group_size: people } : t));
    const { error } = await supabase().rpc("set_trip_group_size", { p_trip: id, p_people: people });
    if (error) {
      await loadTrip();
      throw new Error(errorText(error));
    }
  }

  /** One line's own amount, or with null the app's estimate again; no line at all resets every line. */
  async function setOwnCost(part: BudgetPartKey | null, own: OwnCost | null) {
    setTrip((t) => {
      if (!t) return t;
      const own_costs = part ? { ...t.own_costs } : {};
      if (part && own) own_costs[part] = own;
      else if (part) delete own_costs[part];
      return { ...t, own_costs };
    });
    const { error } = await supabase().rpc("set_trip_own_cost", {
      p_trip: id,
      p_part: part,
      p_amount: own?.amount ?? null,
      p_per: own?.per ?? null,
    });
    if (error) {
      await loadTrip();
      throw new Error(errorText(error));
    }
  }

  async function saveBudget(next: BudgetSettings) {
    const { error } = await supabase().rpc("set_trip_budget", {
      p_trip: id,
      p_tier: next.tier,
      p_travel_mode: next.travelMode,
      p_room_sharing: next.roomSharing,
      p_budget_cap_inr: next.cap,
      p_start_city: next.startCity ?? "",
    });
    if (error) throw new Error(errorText(error));
    await loadTrip();
  }

  async function setLocked(next: boolean) {
    const { error } = await supabase()
      .from("trips")
      .update({ status: next ? "locked" : "planning" })
      .eq("id", id);
    if (error) throw new Error(errorText(error));
    await Promise.all([loadTrip(), loadPlaces()]);
  }

  async function sendMessage(body: string) {
    const { data, error } = await supabase().from("messages").insert({ trip_id: id, body }).select("*").single();
    if (error) throw error;
    const m = data as Message;
    setMessages((list) => (list.some((x) => x.id === m.id) ? list : [...list, m]));
  }

  // The day plan (see lib/dayplan.ts). Worked out here, before the early returns below, because the
  // real roads for its legs come from a hook (see lib/roads.ts).
  const byPlan = trip
    ? planDays(
        tripPlaces.filter((tp) => tp.status !== "dropped").map((tp) => ({ tp })),
        tripDays(trip.start_date, trip.end_date),
      )
    : null;
  const chainOf = (d: { from: { tp: TripPlace } | null; stops: { tp: TripPlace }[] }) =>
    [...(d.from ? [d.from] : []), ...d.stops].map(({ tp }) => tp.place);
  const roads = useRoads(
    (byPlan?.days ?? []).flatMap((d) => {
      const chain = chainOf(d);
      return chain.slice(1).map((b, i) => [chain[i], b] as [Place, Place]);
    }),
  );

  if (me.status !== "in" || needsLogin || trip === undefined) {
    return (
      <main className="page">
        {error ? (
          <div className="notice err" role="alert">
            {error}
          </div>
        ) : (
          <Waiting label="Opening the trip room…" problem={me.status === "error" ? me.message : null} />
        )}
      </main>
    );
  }

  if (trip === null) {
    return (
      <>
        <TopBar title="Trip not found" />
        <main className="page">
          <div className="panel">
            <p style={{ marginTop: 0 }}>This trip doesn&apos;t exist, or you&apos;re not in it yet. Ask a friend for the invite link.</p>
            <Link href="/" className="ghost">
              Go to your trips
            </Link>
          </div>
        </main>
      </>
    );
  }

  const myRole = people[userId!]?.role;
  const days = tripDays(trip.start_date, trip.end_date);
  const meta = [
    trip.main.name,
    dateRange(trip.start_date, trip.end_date),
    days ? `${days} days` : null,
    trip.start_city ? `from ${trip.start_city}` : null,
    trip.budget_cap_inr ? `cap ${inr(trip.budget_cap_inr)} each` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const hilly = isHilly(trip.main);

  // Every place someone added is on the trip (there's no voting). Numbers follow the plan: Day 1's
  // places in visiting order, then Day 2's, and so on, then places not on a day. So each day's
  // numbers count up along its route, and the map, Places and Plan tabs all agree.
  const planned = byPlan ?? planDays<{ tp: TripPlace }>([], days);
  const numberOf = new Map(
    [...planned.days.flatMap((d) => d.stops), ...planned.unplanned].map(({ tp }, i) => [tp.id, i + 1]),
  );
  // Each leg of a day: the real road once it has arrived, otherwise a straight line and the usual guess.
  const legsOf = (d: (typeof planned.days)[number]) => {
    const chain = chainOf(d);
    return chain.slice(1).map((b, i) => {
      const a = chain[i];
      const road = roadFor(roads, a, b);
      return road
        ? { path: road.path, km: road.km, minutes: road.minutes as number | null, road: true }
        : { path: [[a.lat, a.lng], [b.lat, b.lng]] as [number, number][], km: roadKm(a, b), minutes: null, road: false };
    });
  };
  const withNumber = <S extends { tp: TripPlace }>(s: S) => ({ ...s, n: numberOf.get(s.tp.id)! });
  const plan = {
    ...planned,
    days: planned.days.map((d) => {
      const legs = legsOf(d);
      // Clock times for the day, with sunset where the day ends (when the trip has dates).
      const date = dayDate(trip.start_date, d.day);
      const last = d.stops[d.stops.length - 1]?.tp.place;
      const sun = date && last ? sunTimes(date, last.lat, last.lng) : null;
      return {
        ...d,
        stops: d.stops.map(withNumber),
        from: d.from && withNumber(d.from),
        legs,
        km: Math.round(legs.reduce((sum, leg) => sum + leg.km, 0)),
        timeline: dayTimeline({
          startAt: trip.day_start ?? DAY_START_DEFAULT,
          stops: d.stops.map(({ tp }) => tp.place),
          legs,
          startsElsewhere: !!d.from,
          sunset: sun?.sunset ?? null,
          hilly,
        }),
      };
    }),
    unplanned: planned.unplanned.map(withNumber),
  };
  const shortlist = [...plan.days.flatMap((d) => d.stops), ...plan.unplanned].map(({ tp, n }) => ({ tp, n }));
  const numbered = [
    ...shortlist,
    ...tripPlaces.filter((tp) => tp.status === "dropped").map((tp, i) => ({ tp, n: shortlist.length + i + 1 })),
  ];
  // Each planned day as a line from where it starts (the last place of the day before) through its
  // places in order, for the map. Hidden while Explore has the map.
  const routes: MapRoute[] = exploreArea
    ? []
    : plan.days
        .filter((d) => d.stops.length)
        .map((d) => ({
          day: d.day,
          colour: d.colour,
          stops: [...(d.from ? [d.from] : []), ...d.stops].map(({ tp }) => [tp.place.lat, tp.place.lng] as [number, number]),
          legs: d.legs.map((leg) => ({ ...leg, km: Math.round(leg.km) })),
          label: `Day ${d.day}: ${[...(d.from ? [d.from] : []), ...d.stops].map(({ tp }) => tp.place.name).join(" → ")}${d.km ? ` · about ${d.km} km` : ""}`,
        }));
  const shownDay = routes.some((r) => r.day === focusDay) ? focusDay : null;
  const roster = members.map((m) => people[m.user_id]).filter(Boolean);
  const centres: Spot[] = [
    { name: trip.main.name, lat: trip.main.lat, lng: trip.main.lng },
    ...tripPlaces.map((tp) => ({ name: tp.place.name, lat: tp.place.lat, lng: tp.place.lng })),
  ];
  const shownGems = exploreArea && sights ? filterGems(gemState.gems, gemFilter).slice(0, 40) : [];
  // Nearest first from the circle's exact centre (the server rounds it to share its cache).
  const shownSpots =
    exploreArea && !sights
      ? [...spotState.spots].sort((a, b) => straightKm(exploreArea, a) - straightKm(exploreArea, b)).slice(0, 60)
      : [];
  // Explore's finds as dots on the map.
  const dots: MapDot[] = sights
    ? shownGems.map((g) => ({ ...g, added: onTrip({ ...g, wikidataId: g.id }) }))
    : shownSpots.map((s) => ({ id: s.id, name: s.name, type: s.type, lat: s.lat, lng: s.lng, buzz: null, added: onTrip(s) }));
  async function addDot(dot: MapDot) {
    const gem = shownGems.find((g) => g.id === dot.id);
    const spot = shownSpots.find((s) => s.id === dot.id);
    if (gem) await addGem(gem);
    else if (spot) await addNearby(spot);
  }
  const kindName = EXPLORE_KINDS.find((k) => k.id === exploreKind)!;

  return (
    <>
      <TopBar
        title={trip.name}
        meta={meta}
        aside={<Flags people={roster.map((p) => ({ id: p.id, name: p.name }))} />}
      />
      <main className="wrap">
        <section>
          <InviteBar code={trip.invite_code} tripName={trip.name} memberCount={members.length} />

          <div className="tabs" role="tablist" aria-label="Trip room">
            <button role="tab" aria-selected={tab === "chat"} onClick={() => setTab("chat")}>
              Chat
            </button>
            <button role="tab" aria-selected={tab === "explore"} onClick={() => setTab("explore")}>
              Explore
            </button>
            <button role="tab" aria-selected={tab === "plan"} onClick={() => setTab("plan")}>
              Plan
              {locked ? <b>Locked</b> : shortlist.length ? <b>{shortlist.length}</b> : null}
            </button>
          </div>

          {error ? (
            <div className="notice err" role="alert">
              {error}{" "}
              <button type="button" className="ghost" style={{ minHeight: 32, marginLeft: 8 }} onClick={() => setError(null)}>
                Dismiss
              </button>
            </div>
          ) : null}

          {tab === "chat" ? (
            <ChatPanel
              meId={userId!}
              messages={messages}
              people={people}
              numbered={numbered}
              main={trip.main}
              hilly={hilly}
              onSend={sendMessage}
              onOpenPlan={() => setTab("plan")}
            />
          ) : tab === "explore" && exploreArea ? (
            <ExplorePanel
              locked={locked}
              main={trip.main}
              hilly={hilly}
              kind={exploreKind}
              onKind={setExploreKind}
              area={exploreArea}
              centres={centres}
              onCentre={setGemCentre}
              onRadius={sights ? setGemRadius : setNearRadius}
              filter={gemFilter}
              onFilter={setGemFilter}
              gems={gemState}
              shownGems={shownGems}
              spots={{ ...spotState, spots: shownSpots }}
              onTrip={onTrip}
              onAddGem={addGem}
              onAddNearby={addNearby}
              taken={[trip.main, ...tripPlaces.map((tp) => tp.place)]}
              onAddByName={addPlace}
            />
          ) : (
            <PlanPanel
              trip={trip}
              isAdmin={myRole === "admin"}
              locked={locked}
              hilly={hilly}
              memberCount={members.length}
              shortlist={shortlist}
              plan={plan}
              onSetDays={setDays}
              onSetOrder={setOrder}
              onFitLoose={() => fitLoose(tripPlaces)}
              onSaveBudget={saveBudget}
              onSetGroupSize={setGroupSize}
              onSetOwnCost={setOwnCost}
              onResetOwnCosts={() => setOwnCost(null, null)}
              onSetDayStart={setDayStart}
              onLock={setLocked}
              onRemove={removePlace}
            />
          )}
          <p className="small">
            Road km on the map and in the plan follow OpenStreetMap roads; other distances are straight-line × 1.4. Drive
            times assume about {hilly ? 28 : 40} km/h, so treat them as rough.
          </p>
        </section>

        <aside className="mapcard">
          <h2>{exploreArea ? `${kindName.label} around ${exploreArea.name}` : `Your places around ${trip.main.name}`}</h2>
          <p>
            Tap anywhere on the map to add that spot. Numbers match the Plan tab.
            {routes.length
              ? " Lines follow your places in order, one colour per day, with road km between places. Each day starts where the day before ended. A dashed line is a straight-line guess, shown while its road loads or where none was found."
              : !exploreArea && shortlist.length
                ? " Put places on days in the Plan tab to see each day's route here."
                : null}
          </p>
          <div className="mapbox">
            <TripMap
              home={trip.main}
              showHome={shortlist.length === 0}
              dots={dots}
              area={exploreArea}
              lookup={lookupSpot}
              onAddSpot={addSpot}
              onAddDot={addDot}
              onExploreNear={exploreNear}
              routes={routes}
              focusDay={shownDay}
              pins={numbered.map(({ tp, n }) => ({
                id: tp.id,
                n,
                name: tp.place.name,
                lat: tp.place.lat,
                lng: tp.place.lng,
                on: true,
              }))}
            />
          </div>
          <div className="legend">
            <span>
              <i style={{ background: "var(--acc)" }} />
              Place
            </span>
            {shortlist.length === 0 ? (
              <span>
                <i style={{ background: "var(--ink)" }} />
                {trip.main.name}
              </span>
            ) : null}
            {exploreArea ? (
              <span>
                <i style={{ background: "var(--gem)" }} />
                {kindName.one}
              </span>
            ) : null}
          </div>
          {routes.length ? (
            <div className="legend days" role="group" aria-label="Show one day's route">
              {routes.map((r) => (
                <button
                  key={r.day}
                  type="button"
                  aria-pressed={shownDay === r.day}
                  onClick={() => setFocusDay(shownDay === r.day ? null : r.day)}
                >
                  <i style={{ background: r.colour }} />
                  Day {r.day}
                </button>
              ))}
              {shownDay ? (
                <button type="button" onClick={() => setFocusDay(null)}>
                  All days
                </button>
              ) : null}
              {shownDay ? (
                <a
                  href={directionsUrl((plan.days.find((d) => d.day === shownDay)?.stops ?? []).map(({ tp }) => tp.place))}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open Day {shownDay} in Google Maps
                </a>
              ) : null}
            </div>
          ) : null}
        </aside>
      </main>
    </>
  );
}
