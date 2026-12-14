"use client";

import L from "leaflet";
import { useEffect, useState } from "react";
import { Circle, MapContainer, Marker, Polyline, Popup, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import { roadKm } from "@/lib/geo";
import { errorText } from "@/lib/supabase";
import type { FoundPlace, Gem } from "@/lib/types";

export type MapPin = { id: string; n: number; name: string; lat: number; lng: number; on: boolean };
export type MapGem = Gem & { added: boolean };
/** The circle Hidden gems is searching, shown while that tab is open. */
export type GemArea = { name: string; lat: number; lng: number; radiusKm: number };
export type Spot = { name: string; lat: number; lng: number };
/** One day out: from the main destination through its places in order, and back. */
export type MapRoute = { day: number; colour: string; stops: [number, number][]; label: string };
type Home = { name: string; lat: number; lng: number };

type Props = {
  home: Home;
  pins: MapPin[];
  gems: MapGem[];
  area: GemArea | null;
  /** What is at a tapped point. */
  lookup: (lat: number, lng: number) => Promise<FoundPlace>;
  onAddSpot: (found: FoundPlace) => Promise<void>;
  onAddGem: (gem: Gem) => Promise<void>;
  onGemsNear: (spot: Spot) => void;
  routes: MapRoute[];
  /** A day picked in the legend: its route is drawn on its own and the map zooms to it. */
  focusDay: number | null;
};

const homeIcon = L.divIcon({ className: "kk-pin", html: '<div class="pin home"></div>', iconSize: [16, 16], iconAnchor: [8, 8] });
const gemIcon = L.divIcon({ className: "kk-pin", html: '<div class="pin gem"></div>', iconSize: [16, 16], iconAnchor: [8, 8] });

function pinIcon(n: number, on: boolean) {
  return L.divIcon({
    className: "kk-pin",
    html: `<div class="pin${on ? " on" : ""}">${n}</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

function FitView({ home, pins, area, focus }: { home: Home; pins: MapPin[]; area: GemArea | null; focus: MapRoute | null }) {
  const map = useMap();
  // Refit only when the set of pins, the gems circle or the picked day changes, not on every vote.
  const key = area
    ? `area:${area.lat},${area.lng},${area.radiusKm}`
    : focus
      ? `day:${focus.day}:${focus.stops.join(";")}`
      : `pins:${pins.map((p) => p.id).join(",")}`;
  useEffect(() => {
    if (area) {
      map.fitBounds(L.latLng(area.lat, area.lng).toBounds(area.radiusKm * 2000), { padding: [12, 12] });
      return;
    }
    if (focus) {
      map.fitBounds(L.latLngBounds([[home.lat, home.lng], ...focus.stops]), { padding: [36, 36], maxZoom: 13 });
      return;
    }
    if (!pins.length) {
      map.setView([home.lat, home.lng], 10);
      return;
    }
    const bounds = L.latLngBounds([[home.lat, home.lng], ...pins.map((p) => [p.lat, p.lng] as [number, number])]);
    map.fitBounds(bounds, { padding: [36, 36], maxZoom: 12 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key, home.lat, home.lng]);
  return null;
}

type Tap = {
  key: string;
  at: [number, number];
  phase: "looking" | "ready" | "adding" | "added" | "failed";
  found?: FoundPlace;
  text?: string;
};

/** Tap anywhere: find what is there, then offer to add it or to look for gems around it. */
function TapToAdd({ home, lookup, onAddSpot, onGemsNear }: Pick<Props, "home" | "lookup" | "onAddSpot" | "onGemsNear">) {
  const [tap, setTap] = useState<Tap | null>(null);
  const update = (key: string, change: Partial<Tap>) => setTap((t) => (t?.key === key ? { ...t, ...change } : t));

  useMapEvents({
    click(e) {
      const { lat, lng } = e.latlng.wrap();
      const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
      setTap({ key, at: [lat, lng], phase: "looking" });
      lookup(lat, lng).then(
        (found) => update(key, { phase: "ready", found }),
        (err) => update(key, { phase: "failed", text: errorText(err) }),
      );
    },
  });

  if (!tap) return null;
  const { key, found } = tap;

  async function add() {
    if (!found) return;
    update(key, { phase: "adding", text: undefined });
    try {
      await onAddSpot(found);
      update(key, { phase: "added" });
    } catch (err) {
      update(key, { phase: "ready", text: errorText(err) });
    }
  }

  return (
    <Popup
      key={key}
      position={tap.at}
      eventHandlers={{ remove: () => setTap((t) => (t?.key === key ? null : t)) }}
    >
      <div className="pop" role="status">
        {tap.phase === "looking" ? <p className="pop-sub">Finding what&apos;s here…</p> : null}
        {found ? (
          <>
            <b>{found.name}</b>
            <p className="pop-sub">
              {[found.type, found.district, found.state].filter(Boolean).join(" · ")}
              <br />
              {roadKm(home, found)} km from {home.name}
            </p>
            {tap.phase === "added" ? (
              <p className="pop-ok">Added to the list.</p>
            ) : (
              <button type="button" className="btn" onClick={add} disabled={tap.phase === "adding"}>
                {tap.phase === "adding" ? "Adding…" : "Add to trip"}
              </button>
            )}
            <button
              type="button"
              className="ghost"
              onClick={() => onGemsNear({ name: found.name.replace(/^Spot near /, ""), lat: found.lat, lng: found.lng })}
            >
              Gems near here
            </button>
          </>
        ) : null}
        {tap.text ? <p className="pop-err">{tap.text}</p> : null}
      </div>
    </Popup>
  );
}

function GemMarker({ gem, home, onAddGem }: { gem: MapGem; home: Home; onAddGem: Props["onAddGem"] }) {
  const [phase, setPhase] = useState<"idle" | "adding" | "failed">("idle");
  const [text, setText] = useState("");

  async function add() {
    setPhase("adding");
    try {
      await onAddGem(gem);
      setPhase("idle");
    } catch (err) {
      setText(errorText(err));
      setPhase("failed");
    }
  }

  return (
    <Marker position={[gem.lat, gem.lng]} icon={gemIcon} title={`${gem.name}, buzz ${gem.buzz}`} alt={gem.name}>
      <Tooltip direction="top" offset={[0, -8]}>
        {gem.name}
      </Tooltip>
      <Popup>
        <div className="pop">
          <b>{gem.name}</b>
          <p className="pop-sub">
            {gem.type} · buzz {gem.buzz}
            <br />
            {roadKm(home, gem)} km from {home.name}
          </p>
          {gem.added ? (
            <p className="pop-ok">On the list.</p>
          ) : (
            <button type="button" className="btn" onClick={add} disabled={phase === "adding"}>
              {phase === "adding" ? "Adding…" : "Add to trip"}
            </button>
          )}
          {phase === "failed" ? <p className="pop-err">{text}</p> : null}
        </div>
      </Popup>
    </Marker>
  );
}

/**
 * Real map of the trip: the main destination, numbered pins that match the Places list, and, while
 * Hidden gems is open, blue dots for its suggestions. Tap anywhere to add that spot.
 */
/**
 * A day's loop drawn in its colour: solid out through the places in visiting order, dashed for the
 * drive back, so the direction reads at a glance. Other days fade while one is picked.
 */
function RouteLine({ home, route, faded }: { home: Home; route: MapRoute; faded: boolean }) {
  const start: [number, number] = [home.lat, home.lng];
  const out = [start, ...route.stops];
  const back = [route.stops[route.stops.length - 1], start];
  const look = { color: route.colour, weight: faded ? 3 : 4, opacity: faded ? 0.2 : 0.9, lineCap: "round" as const };
  return (
    <>
      <Polyline positions={out} pathOptions={look}>
        <Tooltip sticky>{route.label}</Tooltip>
      </Polyline>
      <Polyline positions={back} pathOptions={{ ...look, dashArray: "4 8", opacity: faded ? 0.15 : 0.7 }}>
        <Tooltip sticky>{route.label}</Tooltip>
      </Polyline>
    </>
  );
}

export default function TripMap({ home, pins, gems, area, lookup, onAddSpot, onAddGem, onGemsNear, routes, focusDay }: Props) {
  const focus = routes.find((r) => r.day === focusDay) ?? null;
  return (
    <MapContainer center={[home.lat, home.lng]} zoom={10} scrollWheelZoom={false} style={{ height: "100%", width: "100%" }}>
      {/* Standard OpenStreetMap tiles, darkened in CSS to suit the night theme. Fine for development;
          their usage policy rules out heavy traffic, so switch to a keyed provider (Ola Maps, Google,
          MapTiler) before launch. */}
      <TileLayer
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      />
      {area ? (
        <Circle center={[area.lat, area.lng]} radius={area.radiusKm * 1000} pathOptions={{ className: "gem-area" }} interactive={false} />
      ) : null}
      {/* The picked day last, so it draws on top. */}
      {[...routes]
        .sort((a, b) => Number(a.day === focusDay) - Number(b.day === focusDay))
        .map((r) => (
          <RouteLine key={r.day} home={home} route={r} faded={focusDay !== null && r.day !== focusDay} />
        ))}
      {gems.map((g) => (
        <GemMarker key={g.id} gem={g} home={home} onAddGem={onAddGem} />
      ))}
      <Marker position={[home.lat, home.lng]} icon={homeIcon} title={home.name} alt={home.name}>
        <Tooltip permanent direction="right" offset={[8, 0]}>
          {home.name}
        </Tooltip>
      </Marker>
      {pins.map((p) => (
        <Marker
          key={p.id}
          position={[p.lat, p.lng]}
          icon={pinIcon(p.n, p.on)}
          title={`${p.n}. ${p.name}${p.on ? ", shortlisted" : ""}`}
          alt={`${p.n}. ${p.name}`}
          zIndexOffset={500}
        >
          <Tooltip direction="top" offset={[0, -12]}>
            {p.n}. {p.name}
          </Tooltip>
        </Marker>
      ))}
      <TapToAdd home={home} lookup={lookup} onAddSpot={onAddSpot} onGemsNear={onGemsNear} />
      <FitView home={home} pins={pins} area={area} focus={focus} />
    </MapContainer>
  );
}
