import { type NextRequest } from "next/server";
import { placeAt } from "@/lib/osm";
import { readPoint, userFromRequest } from "@/lib/server-auth";

// "What is here?" for a spot someone tapped on the trip map. See src/lib/osm.ts for the source and its limits.

export async function GET(request: NextRequest) {
  if (!(await userFromRequest(request))) {
    return Response.json({ error: "Sign in to add places." }, { status: 401 });
  }
  const point = readPoint(request.nextUrl.searchParams);
  if (!point) return Response.json({ error: "That spot is outside India. KK Squad trips stay inside India." }, { status: 400 });

  try {
    // Round to about 10 m so taps on the same spot share the cache.
    const place = await placeAt(Number(point.lat.toFixed(4)), Number(point.lng.toFixed(4)));
    if (!place) {
      return Response.json({ error: "That spot is outside India. KK Squad trips stay inside India." }, { status: 404 });
    }
    return Response.json({ place });
  } catch {
    return Response.json({ error: "The map lookup is not responding. Try again in a minute." }, { status: 502 });
  }
}
