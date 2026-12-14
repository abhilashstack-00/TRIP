// Grouping shortlisted places into days, and the order to visit them in.
// Distances use the same rough maths as the rest of the app (see geo.ts).

import { roadKm } from "./geo";

type Point = { lat: number; lng: number };
type Stop = Point & { id: string };

/** Compass bearing from a to b, 0 to 360 degrees. Good enough to tell "north of town" from "south". */
function bearing(a: Point, b: Point): number {
  const rad = (x: number) => (x * Math.PI) / 180;
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/**
 * Splits places into day trips from the base. Places are swept around the compass (starting at the
 * widest gap, so one cluster isn't cut in two), and the sweep is cut into one run per day so the total
 * driving is as short as possible, with no day holding more than its fair share. The shortest day
 * trips go on the first and last days, which are usually spent travelling. Returns each place's day.
 */
export function autoPlan(base: Point, stops: Stop[], days: number): Map<string, number> {
  const plan = new Map<string, number>();
  if (!stops.length || days < 1) return plan;

  const around = stops.map((s) => ({ s, angle: bearing(base, s) })).sort((a, b) => a.angle - b.angle);
  let widest = 0;
  let start = 0;
  around.forEach((cur, i) => {
    const next = around[(i + 1) % around.length];
    const gap = (next.angle - cur.angle + 360) % 360 || (around.length === 1 ? 360 : 0);
    if (gap > widest) {
      widest = gap;
      start = (i + 1) % around.length;
    }
  });
  const sweep = [...around.slice(start), ...around.slice(0, start)].map((x) => x.s);

  // Least total km to cover the first j places of the sweep in g day trips (each run kept in order).
  const n = sweep.length;
  const groups = Math.min(days, n);
  const most = Math.ceil(n / groups);
  const runKm = (from: number, to: number) => loopKm(base, visitOrder(base, sweep.slice(from, to)));
  const best = Array.from({ length: groups + 1 }, () => new Array<number>(n + 1).fill(Infinity));
  const cutAt = Array.from({ length: groups + 1 }, () => new Array<number>(n + 1).fill(-1));
  best[0][0] = 0;
  for (let g = 1; g <= groups; g++) {
    for (let j = 1; j <= n; j++) {
      for (let i = Math.max(0, j - most); i < j; i++) {
        const km = best[g - 1][i] + runKm(i, j);
        if (km < best[g][j]) {
          best[g][j] = km;
          cutAt[g][j] = i;
        }
      }
    }
  }
  const runs: { ids: string[]; km: number }[] = [];
  for (let g = groups, j = n; g > 0; g--) {
    const i = cutAt[g][j];
    runs.push({ ids: sweep.slice(i, j).map((s) => s.id), km: runKm(i, j) });
    j = i;
  }

  // Shortest runs on day 1 and the last day, longer ones in between.
  runs.sort((a, b) => a.km - b.km);
  const order = groups === 1 ? [1] : [1, groups, ...Array.from({ length: groups - 2 }, (_, i) => i + 2)];
  runs.forEach((run, i) => run.ids.forEach((id) => plan.set(id, order[i])));
  return plan;
}

/** The order to visit places in from the base: always the nearest place not yet visited. */
export function visitOrder<T extends Point>(base: Point, stops: T[]): T[] {
  const left = [...stops];
  const order: T[] = [];
  let here: Point = base;
  while (left.length) {
    let best = 0;
    left.forEach((p, i) => {
      if (roadKm(here, p) < roadKm(here, left[best])) best = i;
    });
    here = left[best];
    order.push(left.splice(best, 1)[0]);
  }
  return order;
}

/** Road km for a day out: base, each place in order, and back to base. */
export function loopKm(base: Point, ordered: Point[]): number {
  if (!ordered.length) return 0;
  let km = 0;
  let here = base;
  for (const p of ordered) {
    km += roadKm(here, p);
    here = p;
  }
  return km + roadKm(here, base);
}
