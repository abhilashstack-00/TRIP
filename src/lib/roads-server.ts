import "server-only";
import { cacheLife } from "next/cache";
import { OUTSIDE_USER_AGENT } from "@/lib/server-auth";

// The road between two places, from a free routing service, for drawing real routes and real km.
// OpenRouteService by HeiGIT (free plan: a key from openrouteservice.org in ORS_API_KEY, about 2,000
// routes a day) is tried first when the key is set. The public OSRM server needs no key but is meant for
// light use only (about one request a second), so it's the backup. Both use OpenStreetMap roads.
// The app saves every answer in route_legs, so each pair of places is asked for once.

export type RoadAnswer = { km: number; minutes: number; path: string; source: "ors" | "osrm" };

// OpenRouteService moved here from api.openrouteservice.org (switched off in November 2026).
const ORS = "https://api.heigit.org/openrouteservice/v2/directions/driving-car";
const OSRM = "https://router.project-osrm.org/route/v1/driving";

const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;

async function fromOrs(key: string, a: [number, number], b: [number, number]): Promise<RoadAnswer> {
  const res = await fetch(ORS, {
    method: "POST",
    headers: { Authorization: key, "Content-Type": "application/json", Accept: "application/json", "User-Agent": OUTSIDE_USER_AGENT },
    // radiuses -1: snap each end to the nearest road however far (a waterfall or lake can be well off the road).
    body: JSON.stringify({ coordinates: [[a[1], a[0]], [b[1], b[0]]], radiuses: [-1, -1], instructions: false, geometry_simplify: true }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`OpenRouteService ${res.status}`);
  const route = (await res.json())?.routes?.[0];
  const { distance = 0, duration = 0 } = route?.summary ?? {};
  if (typeof route?.geometry !== "string" || !ok(distance) || !ok(duration)) throw new Error("OpenRouteService gave no route");
  return { km: distance / 1000, minutes: duration / 60, path: route.geometry, source: "ors" };
}

async function fromOsrm(a: [number, number], b: [number, number]): Promise<RoadAnswer> {
  const url = `${OSRM}/${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=polyline&steps=false&alternatives=false`;
  const res = await fetch(url, { headers: { "User-Agent": OUTSIDE_USER_AGENT }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`OSRM ${res.status}`);
  const body = await res.json();
  const route = body?.code === "Ok" ? body.routes?.[0] : null;
  if (typeof route?.geometry !== "string" || !ok(route.distance) || !ok(route.duration)) throw new Error("OSRM gave no route");
  return { km: route.distance / 1000, minutes: route.duration / 60, path: route.geometry, source: "osrm" };
}

/**
 * The road from a to b. Remembered for a day on this server (failures are not remembered, so they
 * are tried again next time). Throws when neither service has a route.
 */
export async function roadBetween(aLat: number, aLng: number, bLat: number, bLng: number): Promise<RoadAnswer> {
  "use cache";
  cacheLife("days");
  const a: [number, number] = [aLat, aLng];
  const b: [number, number] = [bLat, bLng];
  const key = process.env.ORS_API_KEY;
  if (key) {
    try {
      return await fromOrs(key, a, b);
    } catch (err) {
      // Out of quota, a wrong key, down or no route: the public OSRM server is next. Logged so a
      // broken key shows up in the server logs.
      console.warn(`Road route: ${err instanceof Error ? err.message : err}; using OSRM instead`);
    }
  }
  return fromOsrm(a, b);
}
