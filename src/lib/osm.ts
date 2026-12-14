import "server-only";
import { cacheLife } from "next/cache";
import { OUTSIDE_USER_AGENT } from "@/lib/server-auth";
import type { ExploreKind } from "@/lib/placekinds";
import type { FoundPlace, NearbySpot } from "@/lib/types";

// OpenStreetMap's Nominatim geocoder, used for "add a place by name", "tap the map to add a spot"
// and the hotels, cafes and restaurants in Explore.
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
  restaurant: "Restaurant",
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
  hotel: "Hotel",
  guest_house: "Guest house",
  hostel: "Hostel",
  resort: "Resort",
  motel: "Motel",
  chalet: "Cottage",
  apartment: "Apartment",
};

/** Features that make poor trip places on their own: tap a road and you mean the spot, not the road. */
const NOT_A_PLACE = new Set(["highway", "building", "landuse", "boundary", "railway", "power", "man_made", "office"]);

export type NominatimResult = {
  osm_type?: string;
  extratags?: Record<string, string> | null;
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

/** What each Explore kind asks Nominatim for. Its "amenity" search also matches names, so "resort" finds resorts tagged as hotels. */
const NEARBY_SEARCHES: Record<Exclude<ExploreKind, "sights">, string[]> = {
  stays: ["hotel", "guest_house", "resort"],
  cafes: ["cafe"],
  food: ["restaurant"],
};

/** The OpenStreetMap tags each kind accepts, so a search for "resort" can't bring back a resort's restaurant. */
const NEARBY_TAGS: Record<Exclude<ExploreKind, "sights">, Set<string>> = {
  stays: new Set(["hotel", "guest_house", "hostel", "motel", "resort", "chalet", "apartment", "camp_site"]),
  cafes: new Set(["cafe"]),
  food: new Set(["restaurant"]),
};

const words = (v: string) => v.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

function nearbyOf(r: NominatimResult): NearbySpot | null {
  if (!r.osm_type || !r.osm_id || !r.name) return null;
  const t = r.extratags ?? {};
  const a = r.address ?? {};
  const { district, state } = where(a);
  let type = typeOf(r);
  if (r.type === "guest_house" && /homestay/i.test(`${t.guest_house ?? ""} ${r.name}`)) type = "Homestay";
  if (r.type === "camp_site") type = "Camp";
  const site = (t.website ?? t["contact:website"] ?? "").split(";")[0].trim();
  const phone = (t.phone ?? t["contact:phone"] ?? t["contact:mobile"] ?? "").split(/[;,]/)[0].replace(/[^\d+ ]/g, "").trim();
  const stars = Number.parseInt(t.stars ?? "", 10);
  const veg = t["diet:vegetarian"];
  return {
    id: `${r.osm_type}/${r.osm_id}`,
    name: r.name.slice(0, 120),
    type,
    lat: Number(r.lat),
    lng: Number(r.lon),
    locality: a.hamlet ?? a.neighbourhood ?? a.suburb ?? a.village ?? a.town ?? a.city ?? null,
    district,
    state,
    cuisine: t.cuisine
      ? t.cuisine
          .split(";")
          .map((c) => words(c.trim()))
          .filter(Boolean)
          .slice(0, 3)
          .join(", ")
      : null,
    veg: veg === "only" ? "only" : veg === "yes" ? "options" : null,
    stars: stars >= 1 && stars <= 7 ? stars : null,
    website: /^https?:\/\//i.test(site) ? site : /^www\./i.test(site) ? `https://${site}` : null,
    phone: phone.replace(/\D/g, "").length >= 8 ? phone : null,
  };
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * Hotels and guest houses, cafes, or restaurants within `radiusKm` of a point, nearest first.
 * Nominatim gives at most 40 per search, ranked by how well known they are, which is plenty for a
 * few km around a destination. Its usage policy allows one request a second, so the searches for
 * stays run one after another. Cached for a day per area.
 */
export async function spotsAround(
  kind: Exclude<ExploreKind, "sights">,
  lat: number,
  lng: number,
  radiusKm: number,
): Promise<NearbySpot[]> {
  "use cache";
  cacheLife("days");

  const dLat = radiusKm / 111;
  const dLng = radiusKm / (111 * Math.cos((lat * Math.PI) / 180));
  const viewbox = [lng - dLng, lat + dLat, lng + dLng, lat - dLat].map((v) => v.toFixed(4)).join(",");
  const found = new Map<string, { spot: NearbySpot; km: number }>();
  for (const [i, amenity] of NEARBY_SEARCHES[kind].entries()) {
    if (i) await pause(1100);
    const rows = (await nominatim("search", {
      amenity,
      viewbox,
      bounded: "1",
      limit: "40",
      extratags: "1",
      countrycodes: "in",
    })) as NominatimResult[];
    for (const r of rows) {
      if (!NEARBY_TAGS[kind].has(r.type ?? "")) continue;
      const spot = nearbyOf(r);
      if (!spot || found.has(spot.id)) continue;
      const km = Math.hypot((spot.lat - lat) * 111, (spot.lng - lng) * 111 * Math.cos((lat * Math.PI) / 180));
      if (km <= radiusKm) found.set(spot.id, { spot, km });
    }
  }
  return [...found.values()].sort((a, b) => a.km - b.km).map(({ spot }) => spot);
}
