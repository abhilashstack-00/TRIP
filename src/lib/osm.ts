import "server-only";
import { cacheLife } from "next/cache";
import { OUTSIDE_USER_AGENT } from "@/lib/server-auth";
import type { FoundPlace } from "@/lib/types";

// OpenStreetMap's Nominatim geocoder, used for "add a place by name" and "tap the map to add a spot".
// It needs no API key. Its usage policy allows light use only (about one request a second, no
// search-as-you-type), so the app calls it on explicit actions, caches answers for a day, and only
// signed-in people can use it. Swap it for Google Places or Ola Maps (as the design doc plans) before
// real traffic.

const NOMINATIM = "https://nominatim.openstreetmap.org";

const TYPE_NAMES: Record<string, string> = {
  waterfall: "Waterfall",
  peak: "Viewpoint",
  viewpoint: "Viewpoint",
  mountain_pass: "Viewpoint",
  cafe: "Cafe",
  restaurant: "Food",
  village: "Village",
  hamlet: "Village",
  town: "Town",
  city: "City",
  suburb: "Area",
  lake: "Lake",
  water: "Lake",
  beach: "Beach",
  fort: "Heritage",
  castle: "Heritage",
  ruins: "Heritage",
  temple: "Temple",
  place_of_worship: "Temple",
  museum: "Museum",
  attraction: "Attraction",
  valley: "Valley",
  national_park: "Park",
  nature_reserve: "Park",
  park: "Park",
  camp_site: "Camp",
  hotel: "Stay",
  guest_house: "Stay",
  hostel: "Stay",
};

/** Features that make poor trip places on their own: tap a road and you mean the spot, not the road. */
const NOT_A_PLACE = new Set(["highway", "building", "landuse", "boundary", "railway", "power", "man_made", "office"]);

export type NominatimResult = {
  osm_type?: string;
  osm_id?: number;
  lat: string;
  lon: string;
  name?: string;
  display_name: string;
  category?: string;
  type?: string;
  address?: Record<string, string>;
  error?: string;
};

async function nominatim(path: "search" | "reverse", params: Record<string, string>): Promise<unknown> {
  const url = new URL(`${NOMINATIM}/${path}`);
  for (const [k, v] of Object.entries({ format: "jsonv2", addressdetails: "1", ...params })) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { "User-Agent": OUTSIDE_USER_AGENT, "Accept-Language": "en" } });
  if (!res.ok) throw new Error(`Nominatim answered ${res.status}`);
  return res.json();
}

function where(a: Record<string, string>) {
  const district = a.state_district ?? a.county ?? a.district ?? null;
  return { district: district?.replace(/ District$/i, "") ?? null, state: a.state ?? null };
}

function typeOf(r: NominatimResult) {
  return TYPE_NAMES[r.type ?? ""] ?? TYPE_NAMES[r.category ?? ""] ?? "Place";
}

function toFound(r: NominatimResult): FoundPlace {
  const name = r.name || r.display_name.split(",")[0].trim();
  const { district, state } = where(r.address ?? {});
  return {
    osm_id: r.osm_type && r.osm_id ? `${r.osm_type}/${r.osm_id}` : null,
    name,
    label: [name, district, state].filter(Boolean).join(", "),
    type: typeOf(r),
    state,
    district,
    lat: Number(r.lat),
    lng: Number(r.lon),
  };
}

/** Up to six places in India matching a name. */
export async function searchIndia(query: string): Promise<FoundPlace[]> {
  "use cache";
  cacheLife("days");

  const rows = (await nominatim("search", { q: query, countrycodes: "in", limit: "6" })) as NominatimResult[];
  return rows.filter((r) => r.address?.country_code === "in").map(toFound);
}

/**
 * What is at a tapped point. A named place there (a waterfall, a cafe, a village) comes back as itself;
 * otherwise the spot itself, named after the nearest village or town. Null when the point is outside India.
 */
export async function placeAt(lat: number, lng: number): Promise<FoundPlace | null> {
  "use cache";
  cacheLife("days");

  const r = (await nominatim("reverse", { lat: String(lat), lon: String(lng), zoom: "18" })) as NominatimResult;
  if (r.error || r.address?.country_code !== "in") return null;

  if (r.name && !NOT_A_PLACE.has(r.category ?? "")) return toFound(r);

  const a = r.address ?? {};
  const near = a.hamlet ?? a.village ?? a.neighbourhood ?? a.suburb ?? a.town ?? a.city ?? a.county ?? a.state_district;
  const name = near ? `Spot near ${near}` : "Pinned spot";
  const { district, state } = where(a);
  return {
    osm_id: null,
    name,
    label: [name, district, state].filter(Boolean).join(", "),
    type: "Pinned spot",
    state,
    district,
    lat,
    lng,
  };
}
