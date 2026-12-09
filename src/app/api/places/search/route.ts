import { type NextRequest } from "next/server";
import { cacheLife } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import type { FoundPlace } from "@/lib/types";

// India-wide place search for "add a place by name", used when a name isn't in our own place list yet.
// For now this asks OpenStreetMap's Nominatim, which needs no API key. Its usage policy allows light use
// only (about one request a second, no search-as-you-type), so the app calls this on an explicit search,
// results are cached for a day, and only signed-in people can use it.
// Swap this for Google Places or Ola Maps (as the design doc plans) before real traffic.

const NOMINATIM = "https://nominatim.openstreetmap.org/search";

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
  beach: "Beach",
  fort: "Heritage",
  castle: "Heritage",
  temple: "Temple",
  place_of_worship: "Temple",
  museum: "Museum",
  attraction: "Attraction",
  valley: "Valley",
  national_park: "Park",
  nature_reserve: "Park",
  park: "Park",
};

type NominatimResult = {
  osm_type: string;
  osm_id: number;
  lat: string;
  lon: string;
  name?: string;
  display_name: string;
  category?: string;
  type?: string;
  address?: Record<string, string>;
};

async function searchIndia(query: string): Promise<FoundPlace[]> {
  "use cache";
  cacheLife("days");

  const url = new URL(NOMINATIM);
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("countrycodes", "in");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", "6");

  const res = await fetch(url, {
    headers: { "User-Agent": "KKSquad/0.1 (trip planner, development)", "Accept-Language": "en" },
  });
  if (!res.ok) throw new Error(`Place search failed (${res.status})`);
  const rows = (await res.json()) as NominatimResult[];

  return rows
    .filter((r) => r.address?.country_code === "in")
    .map((r) => {
      const a = r.address ?? {};
      const name = r.name || r.display_name.split(",")[0].trim();
      const district = a.state_district ?? a.county ?? a.district ?? null;
      const state = a.state ?? null;
      return {
        osm_id: `${r.osm_type}/${r.osm_id}`,
        name,
        label: [name, district, state].filter(Boolean).join(", "),
        type: TYPE_NAMES[r.type ?? ""] ?? TYPE_NAMES[r.category ?? ""] ?? "Place",
        state,
        district: district?.replace(/ District$/i, "") ?? null,
        lat: Number(r.lat),
        lng: Number(r.lon),
      };
    });
}

export async function GET(request: NextRequest) {
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token) return Response.json({ error: "Sign in to search places." }, { status: 401 });

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data.user) return Response.json({ error: "Sign in to search places." }, { status: 401 });

  const query = (request.nextUrl.searchParams.get("q") ?? "").trim().replace(/\s+/g, " ");
  if (query.length < 2 || query.length > 100) {
    return Response.json({ error: "Type between 2 and 100 characters." }, { status: 400 });
  }

  try {
    const results = await searchIndia(query.toLowerCase());
    return Response.json({ results });
  } catch {
    return Response.json({ error: "Place search is not responding. Try again in a minute." }, { status: 502 });
  }
}
