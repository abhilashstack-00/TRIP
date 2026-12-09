"use client";

import L from "leaflet";
import { useEffect } from "react";
import { MapContainer, Marker, TileLayer, Tooltip, useMap } from "react-leaflet";

export type MapPin = { id: string; n: number; name: string; lat: number; lng: number; on: boolean };
type Home = { name: string; lat: number; lng: number };

const homeIcon = L.divIcon({ className: "kk-pin", html: '<div class="pin home"></div>', iconSize: [16, 16], iconAnchor: [8, 8] });

function pinIcon(n: number, on: boolean) {
  return L.divIcon({
    className: "kk-pin",
    html: `<div class="pin${on ? " on" : ""}">${n}</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

function FitToPins({ home, pins }: { home: Home; pins: MapPin[] }) {
  const map = useMap();
  const key = pins.map((p) => p.id).join(",");
  useEffect(() => {
    if (!pins.length) {
      map.setView([home.lat, home.lng], 10);
      return;
    }
    const bounds = L.latLngBounds([[home.lat, home.lng], ...pins.map((p) => [p.lat, p.lng] as [number, number])]);
    map.fitBounds(bounds, { padding: [36, 36], maxZoom: 12 });
    // Refit only when the set of pins changes, not on every vote.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key, home.lat, home.lng]);
  return null;
}

/** Real map of the trip: the main destination plus numbered pins that match the Places list. */
export default function TripMap({ home, pins }: { home: Home; pins: MapPin[] }) {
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
        >
          <Tooltip direction="top" offset={[0, -12]}>
            {p.n}. {p.name}
          </Tooltip>
        </Marker>
      ))}
      <FitToPins home={home} pins={pins} />
    </MapContainer>
  );
}
