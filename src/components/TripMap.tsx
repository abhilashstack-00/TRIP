"use client";

import L from "leaflet";
import { useEffect, useState } from "react";
import { Circle, MapContainer, Marker, Polyline, Popup, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import { roadKm } from "@/lib/geo";
import { directionsUrl } from "@/lib/gmaps";
import { errorText } from "@/lib/supabase";
import type { FoundPlace } from "@/lib/types";

export type MapPin = { id: string; n: number; name: string; lat: number; lng: number; on: boolean };
/** Something Explore found (a sight, stay, cafe or restaurant), shown as a blue dot. Buzz is for sights only. */
export type MapDot = { id: string; name: string; type: string; lat: number; lng: number; buzz: number | null; added: boolean };
/** The circle Explore is searching, shown while that tab is open. */
export type GemArea = { name: string; lat: number; lng: number; radiusKm: number };
export type Spot = { name: string; lat: number; lng: number };
/** One leg of a day's drive: the road (or, with `road` false, a straight-line guess) and its km. */
export type MapLeg = { path: [number, number][]; km: number; road: boolean };
/** One day's drive: from where the day starts (the day before's last place) through its places in order. */
export type MapRoute = { day: number; colour: string; stops: [number, number][]; legs: MapLeg[]; label: string };
type Home = { name: string; lat: number; lng: number };

type Props = {
  /** The main destination: the map starts there, and dot and tapped-spot distances are from it. */
  home: Home;
  /** Mark the main destination on the map. Left off once the trip has places, as routes don't run through it. */
  showHome: boolean;
  pins: MapPin[];
  dots: MapDot[];
  area: GemArea | null;
  /** What is at a tapped point. */
  lookup: (lat: number, lng: number) => Promise<FoundPlace>;
  onAddSpot: (found: FoundPlace) => Promise<void>;
  onAddDot: (dot: MapDot) => Promise<void>;
  onExploreNear: (spot: Spot) => void;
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
  // Refit only when the set of pins, the gems circle or the picked day changes.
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
      map.fitBounds(L.latLngBounds(focus.stops), { padding: [36, 36], maxZoom: 13 });
      return;
    }
    if (!pins.length) {
      map.setView([home.lat, home.lng], 10);
      return;
    }
    const bounds = L.latLngBounds(pins.map((p) => [p.lat, p.lng] as [number, number]));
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

/** Tap anywhere: find what is there, then offer to add it or to explore around it. */
function TapToAdd({ home, lookup, onAddSpot, onExploreNear }: Pick<Props, "home" | "lookup" | "onAddSpot" | "onExploreNear">) {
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
              <p className="pop-ok">Added to the trip.</p>
            ) : (
              <button type="button" className="btn" onClick={add} disabled={tap.phase === "adding"}>
                {tap.phase === "adding" ? "Adding…" : "Add to trip"}
              </button>
            )}
            <button
              type="button"
              className="ghost"
              onClick={() => onExploreNear({ name: found.name.replace(/^Spot near /, ""), lat: found.lat, lng: found.lng })}
            >
              Explore near here
            </button>
          </>
        ) : null}
        {tap.text ? <p className="pop-err">{tap.text}</p> : null}
      </div>
    </Popup>
  );
}

function DotMarker({ dot: gem, home, onAddDot }: { dot: MapDot; home: Home; onAddDot: Props["onAddDot"] }) {
  const [phase, setPhase] = useState<"idle" | "adding" | "failed">("idle");
  const [text, setText] = useState("");

  async function add() {
    setPhase("adding");
    try {
      await onAddDot(gem);
      setPhase("idle");
    } catch (err) {
      setText(errorText(err));
      setPhase("failed");
    }
  }

  return (
    <Marker position={[gem.lat, gem.lng]} icon={gemIcon} title={gem.buzz ? `${gem.name}, buzz ${gem.buzz}` : gem.name} alt={gem.name}>
      <Tooltip direction="top" offset={[0, -8]}>
        {gem.name}
      </Tooltip>
      <Popup>
        <div className="pop">
          <b>{gem.name}</b>
          <p className="pop-sub">
            {gem.type}
            {gem.buzz ? ` · buzz ${gem.buzz}` : ""}
            <br />
            {roadKm(home, gem)} km from {home.name}
          </p>
          {gem.added ? (
            <p className="pop-ok">On the trip.</p>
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
 * Real map of the trip: the main destination, numbered pins that match the Plan tab, and, while
 * Explore is open, blue dots for what it found. Tap anywhere to add that spot.
 */
/**
 * A day's loop drawn in its colour: solid out through the places in visiting order, dashed for the
 * drive back, so the direction reads at a glance. Other days fade while one is picked.
 */
/** A leg's road km, as a small label centred on the point it's given. */
function legIcon(km: number, colour: string) {
  return L.divIcon({ className: "kk-leg", html: `<span style="border-color:${colour}">${km} km</span>`, iconSize: [0, 0] });
}

/** Leaves out a leg's label when the leg is shorter than this on screen, so labels don't sit on the pins. */
const LABEL_ROOM_PX = 70;

/** The point halfway along a path, by distance (flat-earth maths is plenty over one leg). */
function halfway(path: [number, number][]): [number, number] {
  if (path.length < 2) return path[0];
  const scale = Math.cos((path[0][0] * Math.PI) / 180);
  const step = (a: [number, number], b: [number, number]) => Math.hypot(b[0] - a[0], (b[1] - a[1]) * scale);
  const total = path.slice(1).reduce((sum, p, i) => sum + step(path[i], p), 0);
  let left = total / 2;
  for (let i = 1; i < path.length; i++) {
    const d = step(path[i - 1], path[i]);
    if (d >= left && d > 0) {
      const t = left / d;
      return [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t];
    }
    left -= d;
  }
  return path[path.length - 1];
}

/**
 * Each leg's road km, written halfway along its line: the same numbers that add up to the day's
 * total in the Plan tab. Only the picked day's, when one is picked. A leg too short to fit a label
 * at this zoom goes without until you zoom in.
 */
function LegLabels({ routes, focusDay }: { routes: MapRoute[]; focusDay: number | null }) {
  const map = useMap();
  const [zoom, setZoom] = useState(() => map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });
  return (
    <>
      {routes
        .filter((r) => focusDay === null || r.day === focusDay)
        .flatMap((r) =>
          r.legs.map((leg, i) => {
            const a = leg.path[0];
            const b = leg.path[leg.path.length - 1];
            if (map.project(a, zoom).distanceTo(map.project(b, zoom)) < LABEL_ROOM_PX) return null;
            return (
              <Marker
                key={`${r.day}:${i}:${a.join()}:${b.join()}:${leg.road}`}
                position={halfway(leg.path)}
                icon={legIcon(leg.km, r.colour)}
                interactive={false}
                keyboard={false}
              />
            );
          }),
        )}
    </>
  );
}

/** One day's drive: from where the day starts, through its places in order. Real roads are solid; straight-line guesses are dashed. */
function RouteLine({ route, faded }: { route: MapRoute; faded: boolean }) {
  const look = { color: route.colour, weight: faded ? 3 : 4, opacity: faded ? 0.2 : 0.9, lineCap: "round" as const };
  return (
    <>
      {route.legs.map((leg, i) => (
        <Polyline
          key={`${i}:${leg.road}`}
          positions={leg.path}
          pathOptions={leg.road ? look : { ...look, dashArray: "6 9", opacity: faded ? 0.2 : 0.75 }}
        >
          <Tooltip sticky>{route.label}</Tooltip>
        </Polyline>
      ))}
    </>
  );
}

export default function TripMap({ home, showHome, pins, dots, area, lookup, onAddSpot, onAddDot, onExploreNear, routes, focusDay }: Props) {
  const focus = routes.find((r) => r.day === focusDay) ?? null;
  return (
    <MapContainer center={[home.lat, home.lng]} zoom={10} scrollWheelZoom={false} style={{ height: "100%", width: "100%" }}>
      {/* Standard OpenStreetMap tiles, warmed slightly in CSS to suit the cream theme. Fine for development;
          their usage policy rules out heavy traffic, so switch to a keyed provider (Ola Maps, Google,
          MapTiler) before launch. */}
      <TileLayer
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · Routes: <a href="https://openrouteservice.org/">openrouteservice.org</a> by HeiGIT, <a href="https://project-osrm.org/">OSRM</a>'
      />
      {area ? (
        <Circle center={[area.lat, area.lng]} radius={area.radiusKm * 1000} pathOptions={{ className: "gem-area" }} interactive={false} />
      ) : null}
      {/* The picked day last, so it draws on top. */}
      {[...routes]
        .sort((a, b) => Number(a.day === focusDay) - Number(b.day === focusDay))
        .map((r) => (
          <RouteLine key={r.day} route={r} faded={focusDay !== null && r.day !== focusDay} />
        ))}
      <LegLabels routes={routes} focusDay={focusDay} />
      {dots.map((d) => (
        <DotMarker key={d.id} dot={d} home={home} onAddDot={onAddDot} />
      ))}
      {showHome ? (
        <Marker position={[home.lat, home.lng]} icon={homeIcon} title={home.name} alt={home.name}>
          <Tooltip permanent direction="right" offset={[8, 0]}>
            {home.name}
          </Tooltip>
        </Marker>
      ) : null}
      {pins.map((p) => (
        <Marker
          key={`${p.id}:${p.n}`}
          position={[p.lat, p.lng]}
          icon={pinIcon(p.n, p.on)}
          title={`${p.n}. ${p.name}`}
          alt={`${p.n}. ${p.name}`}
          zIndexOffset={500}
        >
          <Tooltip direction="top" offset={[0, -12]}>
            {p.n}. {p.name}
          </Tooltip>
          <Popup>
            <div className="pop">
              <b>
                {p.n}. {p.name}
              </b>
              <a className="ghost" href={directionsUrl([p])} target="_blank" rel="noopener noreferrer">
                Directions in Google Maps
              </a>
            </div>
          </Popup>
        </Marker>
      ))}
      <TapToAdd home={home} lookup={lookup} onAddSpot={onAddSpot} onExploreNear={onExploreNear} />
      <FitView home={home} pins={pins} area={area} focus={focus} />
    </MapContainer>
  );
}
