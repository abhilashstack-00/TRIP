"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { browser } from "react-dom";
import { Flags } from "@/components/Flags";
import { TopBar } from "@/components/TopBar";
import type { GemArea, MapRoute, Spot } from "@/components/TripMap";
import { PLACE_COLUMNS } from "@/lib/columns";
import { errorText, supabase } from "@/lib/supabase";
import { useMe } from "@/lib/session";
import { Waiting } from "@/components/Waiting";
import { planDays } from "@/lib/dayplan";
import { dateRange, inr, tripDays } from "@/lib/format";
import { filterGems, useGems, type GemFilter } from "@/lib/gems";
import { isHilly, straightKm } from "@/lib/geo";
import { api, saveGem, savePlace } from "@/lib/places";
import type { FoundPlace, Gem, Member, Message, Place, PlaceSource, Profile, Trip, TripPlace, Vote, VoteValue } from "@/lib/types";
import { ChatPanel } from "./ChatPanel";
import { GemsPanel } from "./GemsPanel";
import { PlacesPanel } from "./PlacesPanel";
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
  const [votes, setVotes] = useState<Vote[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [tab, setTab] = useState<"chat" | "places" | "gems" | "plan">("chat");
  /** A day picked in the map legend, shown on its own. */
  const [focusDay, setFocusDay] = useState<number | null>(null);
  const [gemCentre, setGemCentre] = useState<Spot | null>(null);
  const [gemRadius, setGemRadius] = useState(40);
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
    if (error) return setError(errorText(error));
    setTripPlaces(data as TripPlace[]);
  }, [id]);

  const loadVotes = useCallback(async () => {
    const { data, error } = await supabase().from("votes").select("*").eq("trip_id", id);
    if (error) return setError(errorText(error));
    setVotes(data as Vote[]);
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
      if (data) await Promise.all([loadMembers(), loadPlaces(), loadVotes(), loadMessages()]);
    })();
    return () => {
      live = false;
    };
  }, [id, userId, fetchTrip, loadMembers, loadPlaces, loadVotes, loadMessages]);

  // Live updates: chat, votes, places, members, and the trip's budget settings and lock.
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
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "votes", filter }, () => loadVotes())
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "votes", filter }, () => loadVotes())
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "votes" }, (p) => {
        if (placeIds.current.has((p.old as Partial<Vote>).trip_place_id ?? "")) loadVotes();
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "trip_places", filter }, () => loadPlaces())
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "trip_places", filter }, () => loadPlaces())
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "trip_places" }, (p) => {
        if (placeIds.current.has((p.old as Partial<TripPlace>).id ?? "")) {
          loadPlaces();
          loadVotes();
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
  }, [id, userId, tripFound, loadTrip, loadMembers, loadPlaces, loadVotes, loadMessages]);

  const locked = trip?.status === "locked";

  const people = useMemo<Record<string, RoomPerson>>(
    () =>
      Object.fromEntries(
        members.map((m, i) => [m.user_id, { id: m.user_id, name: profiles[m.user_id]?.name ?? "Friend", index: i, role: m.role }]),
      ),
    [members, profiles],
  );

  // While planning, the shortlist follows the votes live. Once locked it is frozen in the database.
  const shortlisted = useCallback(
    (tp: TripPlace) => {
      if (tp.status === "dropped") return false;
      if (locked) return tp.status === "shortlisted";
      const ups = votes.filter((v) => v.trip_place_id === tp.id && v.value === "up").length;
      return ups * 2 > members.length;
    },
    [votes, members.length, locked],
  );

  async function castVote(tp: TripPlace, value: VoteValue) {
    if (!userId) return;
    if (locked) return setError(LOCKED);
    const sb = supabase();
    const mine = votes.find((v) => v.trip_place_id === tp.id && v.user_id === userId);
    const others = (list: Vote[]) => list.filter((v) => !(v.trip_place_id === tp.id && v.user_id === userId));
    if (mine?.value === value) {
      setVotes(others);
      const { error } = await sb.from("votes").delete().match({ trip_place_id: tp.id, user_id: userId });
      if (error) {
        setError(errorText(error));
        loadVotes();
      }
      return;
    }
    const row = { trip_place_id: tp.id, user_id: userId, trip_id: id, value };
    setVotes((list) => [...others(list), row]);
    const { error } = await sb.from("votes").upsert(row, { onConflict: "trip_place_id,user_id" });
    if (error) {
      setError(errorText(error));
      loadVotes();
    }
  }

  async function addPlace(place: Place, source: PlaceSource = "name", note?: string) {
    if (!trip) return;
    if (locked) throw new Error(LOCKED);
    if (place.id === trip.main_place_id) throw new Error(`${place.name} is the trip's main destination already.`);
    if (tripPlaces.some((tp) => tp.place_id === place.id)) throw new Error(`${place.name} is already on the list.`);
    const { error } = await supabase()
      .from("trip_places")
      .insert({ trip_id: id, place_id: place.id, source, note: note ?? null });
    if (error) throw error;
    await Promise.all([loadPlaces(), loadVotes()]);
  }

  // Map taps and Hidden gems.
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

  function gemsNear(spot: Spot) {
    setGemCentre(spot);
    setTab("gems");
  }

  const gemArea: GemArea | null =
    trip && tab === "gems" ? { ...(gemCentre ?? { name: trip.main.name, lat: trip.main.lat, lng: trip.main.lng }), radiusKm: gemRadius } : null;
  const gemState = useGems(gemArea);

  /** A gem is on the list when the same Wikidata place, or a place with its name close by, is already there. */
  const gemOnList = useCallback(
    (gem: Gem) =>
      tripPlaces.some(
        (tp) =>
          tp.place.wikidata_id === gem.id ||
          (tp.place.name.toLowerCase() === gem.name.toLowerCase() && straightKm(tp.place, gem) < 3),
      ),
    [tripPlaces],
  );

  async function removePlace(tp: TripPlace) {
    if (locked) return setError(LOCKED);
    if (!window.confirm(`Remove ${tp.place.name} from the list? Its votes go too.`)) return;
    const { error } = await supabase().from("trip_places").delete().eq("id", tp.id);
    if (error) return setError(errorText(error));
    await Promise.all([loadPlaces(), loadVotes(), loadMessages()]);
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

  const numbered = tripPlaces.map((tp, i) => ({ tp, n: i + 1 }));
  const shortlist = numbered.filter(({ tp }) => shortlisted(tp));
  const plan = planDays(trip.main, shortlist, days);
  // Each planned day as a loop out from the main destination and back, for the map. Hidden while
  // Hidden gems has the map.
  const routes: MapRoute[] = gemArea
    ? []
    : plan.days
        .filter((d) => d.stops.length)
        .map((d) => ({
          day: d.day,
          colour: d.colour,
          stops: d.stops.map(({ tp }) => [tp.place.lat, tp.place.lng] as [number, number]),
          label: `Day ${d.day}: ${d.stops.map(({ tp }) => tp.place.name).join(" → ")} · about ${d.km} km round trip`,
        }));
  const shownDay = routes.some((r) => r.day === focusDay) ? focusDay : null;
  const shortCount = tripPlaces.filter(shortlisted).length;
  const roster = members.map((m) => people[m.user_id]).filter(Boolean);
  const hilly = isHilly(trip.main);
  const centres: Spot[] = [
    { name: trip.main.name, lat: trip.main.lat, lng: trip.main.lng },
    ...tripPlaces.map((tp) => ({ name: tp.place.name, lat: tp.place.lat, lng: tp.place.lng })),
  ];
  const shownGems = gemArea ? filterGems(gemState.gems, gemFilter).slice(0, 40) : [];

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
            <button role="tab" aria-selected={tab === "places"} onClick={() => setTab("places")}>
              Places
              <b>
                {shortCount}/{tripPlaces.length}
              </b>
            </button>
            <button role="tab" aria-selected={tab === "gems"} onClick={() => setTab("gems")}>
              Hidden gems
            </button>
            <button role="tab" aria-selected={tab === "plan"} onClick={() => setTab("plan")}>
              Plan
              {locked ? <b>Locked</b> : null}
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
              onOpenPlaces={() => setTab("places")}
            />
          ) : tab === "gems" && gemArea ? (
            <GemsPanel
              main={trip.main}
              hilly={hilly}
              area={gemArea}
              centres={centres}
              onCentre={setGemCentre}
              onRadius={setGemRadius}
              filter={gemFilter}
              onFilter={setGemFilter}
              state={gemState}
              shown={shownGems}
              onList={gemOnList}
              onAdd={addGem}
            />
          ) : tab === "plan" ? (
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
              onSaveBudget={saveBudget}
              onLock={setLocked}
            />
          ) : (
            <PlacesPanel
              locked={locked}
              meId={userId!}
              isAdmin={myRole === "admin"}
              main={trip.main}
              hilly={hilly}
              numbered={numbered}
              votes={votes}
              people={people}
              memberCount={members.length}
              shortlisted={shortlisted}
              onVote={castVote}
              onAdd={addPlace}
              onRemove={removePlace}
            />
          )}
          <p className="small">
            Distances are straight-line × 1.4 and drive times assume about {hilly ? 28 : 40} km/h, so treat them as rough.
          </p>
        </section>

        <aside className="mapcard">
          <h2>{gemArea ? `Hidden gems around ${gemArea.name}` : `Your places around ${trip.main.name}`}</h2>
          <p>
            Tap anywhere on the map to add that spot. Numbers match the Places list.
            {routes.length
              ? " Lines show each day's route from " + trip.main.name + " and back; the dashed part is the way back."
              : !gemArea && shortlist.length
                ? " Put places on days in the Plan tab to see each day's route here."
                : null}
          </p>
          <div className="mapbox">
            <TripMap
              home={trip.main}
              gems={shownGems.map((g) => ({ ...g, added: gemOnList(g) }))}
              area={gemArea}
              lookup={lookupSpot}
              onAddSpot={addSpot}
              onAddGem={addGem}
              onGemsNear={gemsNear}
              routes={routes}
              focusDay={shownDay}
              pins={numbered.map(({ tp, n }) => ({
                id: tp.id,
                n,
                name: tp.place.name,
                lat: tp.place.lat,
                lng: tp.place.lng,
                on: shortlisted(tp),
              }))}
            />
          </div>
          <div className="legend">
            <span>
              <i style={{ background: "var(--acc)" }} />
              Shortlisted
            </span>
            <span>
              <i style={{ border: "2px solid var(--acc)" }} />
              Suggested
            </span>
            <span>
              <i style={{ background: "var(--ink)" }} />
              {trip.main.name}
            </span>
            {gemArea ? (
              <span>
                <i style={{ background: "var(--gem)" }} />
                Hidden gem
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
            </div>
          ) : null}
        </aside>
      </main>
    </>
  );
}
