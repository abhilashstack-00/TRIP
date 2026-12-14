import { type NextRequest } from "next/server";
import { spotsAround } from "@/lib/osm";
import { NEARBY_RADII } from "@/lib/placekinds";
import { readPoint, userFromRequest } from "@/lib/server-auth";

// Hotels and guest houses, cafes, or restaurants around a point for the Explore tab, from
// OpenStreetMap (see spotsAround in lib/osm.ts). Sights come from /api/gems instead.

const KINDS = ["stays", "cafes", "food"] as const;

export async function GET(request: NextRequest) {
  if (!(await userFromRequest(request))) {
    return Response.json({ error: "Sign in to explore." }, { status: 401 });
  }
  const params = request.nextUrl.searchParams;
  const point = readPoint(params);
  if (!point) return Response.json({ error: "That spot isn't in India." }, { status: 400 });
  const kind = KINDS.find((k) => k === params.get("kind"));
  if (!kind) return Response.json({ error: "Pick stays, cafes or restaurants." }, { status: 400 });
  const radius = Number(params.get("radius"));
  const radiusKm = (NEARBY_RADII as readonly number[]).includes(radius) ? radius : 5;

  try {
    // Round the centre to about 1 km so a trip's friends share the cache.
    const spots = await spotsAround(kind, Number(point.lat.toFixed(2)), Number(point.lng.toFixed(2)), radiusKm);
    return Response.json({ spots });
  } catch {
    return Response.json({ error: "Couldn't reach OpenStreetMap just now. Try again in a minute." }, { status: 502 });
  }
}
