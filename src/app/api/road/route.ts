import { type NextRequest } from "next/server";
import { straightKm } from "@/lib/geo";
import { roadBetween } from "@/lib/roads-server";
import { readPoint, userFromRequest } from "@/lib/server-auth";

// The road between two places, for the trip map: /api/road?from=lat,lng&to=lat,lng.
// See src/lib/roads-server.ts for the services behind it and their limits.

function point(text: string | null) {
  const [lat, lng] = (text ?? "").split(",");
  return readPoint(new URLSearchParams({ lat: lat ?? "", lng: lng ?? "" }));
}

export async function GET(request: NextRequest) {
  if (!(await userFromRequest(request))) {
    return Response.json({ error: "Sign in to see road routes." }, { status: 401 });
  }
  const from = point(request.nextUrl.searchParams.get("from"));
  const to = point(request.nextUrl.searchParams.get("to"));
  if (!from || !to) return Response.json({ error: "Both ends must be inside India." }, { status: 400 });
  if (straightKm(from, to) > 1500) return Response.json({ error: "Those places are too far apart." }, { status: 400 });

  try {
    const road = await roadBetween(
      Number(from.lat.toFixed(5)),
      Number(from.lng.toFixed(5)),
      Number(to.lat.toFixed(5)),
      Number(to.lng.toFixed(5)),
    );
    return Response.json({ road });
  } catch {
    return Response.json({ error: "No road route found right now." }, { status: 502 });
  }
}
