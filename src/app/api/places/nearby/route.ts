import { type NextRequest } from "next/server";
import { readPoint, userFromRequest } from "@/lib/server-auth";
import type { NearbyName } from "@/lib/types";
import { wikidataPlaces } from "@/lib/wikidata";

// Names of well-known places within 100 km of a trip's destination, for the suggestions shown while
// typing a place name. The browser loads this list once and filters it on every keystroke, so typing
// never sends a request per letter to Wikidata.

export async function GET(request: NextRequest) {
  if (!(await userFromRequest(request))) {
    return Response.json({ error: "Sign in to see suggestions." }, { status: 401 });
  }
  const point = readPoint(request.nextUrl.searchParams);
  if (!point) return Response.json({ error: "That spot isn't in India." }, { status: 400 });

  try {
    // Round the centre to about 1 km so a trip's friends share the cache.
    const found = await wikidataPlaces(Number(point.lat.toFixed(2)), Number(point.lng.toFixed(2)), 100);
    const places: NearbyName[] = found.map(({ id, name, type, lat, lng, sitelinks, aliases }) => ({
      id,
      name,
      type,
      lat,
      lng,
      sitelinks,
      aliases,
    }));
    return Response.json({ places });
  } catch {
    return Response.json({ error: "Couldn't load nearby suggestions." }, { status: 502 });
  }
}
