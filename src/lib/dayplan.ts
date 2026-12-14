// Grouping the trip's places into days, and the order to visit them in.
// Distances use the same rough maths as the rest of the app (see geo.ts).

import { roadKm, straightKm } from "./geo";
import type { TripPlace } from "./types";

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
  const knownKm = new Map<number, number>();
  const runKm = (from: number, to: number) => {
    const key = from * 1000 + to;
    if (!knownKm.has(key)) knownKm.set(key, loopKm(base, visitOrder(base, sweep.slice(from, to))));
    return knownKm.get(key)!;
  };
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

/** Up to this many places, the shortest loop is found exactly; beyond it, a good one. */
const EXACT_UP_TO = 10;

/**
 * The order to visit places in on a day out from the base, so the loop out and back is as short as
 * possible. Exact for up to 10 places; for more, nearest-first improved by untangling crossed legs.
 * Of the two directions round the same loop, it starts with the nearer end.
 */
export function visitOrder<T extends Point>(base: Point, stops: T[]): T[] {
  if (stops.length < 2) return [...stops];
  const order = stops.length <= EXACT_UP_TO ? shortestLoop(base, stops) : untangle(base, nearestFirst(base, stops));
  return straightKm(base, order[0]) <= straightKm(base, order[order.length - 1]) ? order : order.reverse();
}

/** Held-Karp: the exact shortest loop base → every stop → base. Fine for a handful of stops. */
function shortestLoop<T extends Point>(base: Point, stops: T[]): T[] {
  const n = stops.length;
  const legs = stops.map((a) => stops.map((b) => straightKm(a, b)));
  const fromBase = stops.map((s) => straightKm(base, s));
  const full = (1 << n) - 1;
  const cost = Array.from({ length: 1 << n }, () => new Array<number>(n).fill(Infinity));
  const prev = Array.from({ length: 1 << n }, () => new Array<number>(n).fill(-1));
  for (let j = 0; j < n; j++) cost[1 << j][j] = fromBase[j];
  for (let mask = 1; mask <= full; mask++) {
    for (let j = 0; j < n; j++) {
      if (!(mask & (1 << j)) || cost[mask][j] === Infinity) continue;
      for (let k = 0; k < n; k++) {
        if (mask & (1 << k)) continue;
        const next = mask | (1 << k);
        const c = cost[mask][j] + legs[j][k];
        if (c < cost[next][k]) {
          cost[next][k] = c;
          prev[next][k] = j;
        }
      }
    }
  }
  let last = 0;
  for (let j = 1; j < n; j++) {
    if (cost[full][j] + fromBase[j] < cost[full][last] + fromBase[last]) last = j;
  }
  const order: T[] = [];
  for (let mask = full, j = last; j >= 0; ) {
    order.unshift(stops[j]);
    const p = prev[mask][j];
    mask &= ~(1 << j);
    j = p;
  }
  return order;
}

/** Always the nearest place not yet visited. */
function nearestFirst<T extends Point>(base: Point, stops: T[]): T[] {
  const left = [...stops];
  const order: T[] = [];
  let here: Point = base;
  while (left.length) {
    let best = 0;
    left.forEach((p, i) => {
      if (straightKm(here, p) < straightKm(here, left[best])) best = i;
    });
    here = left[best];
    order.push(left.splice(best, 1)[0]);
  }
  return order;
}

/** 2-opt: reverse any stretch of the loop that makes two legs cross, until none is left. */
function untangle<T extends Point>(base: Point, order: T[]): T[] {
  const route: Point[] = [base, ...order, base];
  const d = (a: Point, b: Point) => straightKm(a, b);
  for (let better = true, rounds = 0; better && rounds < 50; rounds++) {
    better = false;
    for (let i = 1; i < route.length - 2; i++) {
      for (let k = i + 1; k < route.length - 1; k++) {
        const now = d(route[i - 1], route[i]) + d(route[k], route[k + 1]);
        const swapped = d(route[i - 1], route[k]) + d(route[i], route[k + 1]);
        if (swapped < now - 1e-9) {
          route.splice(i, k - i + 1, ...route.slice(i, k + 1).reverse());
          better = true;
        }
      }
    }
  }
  return route.slice(1, -1) as T[];
}

/**
 * A day's places in the order they'll be visited. If anyone has set an order for the day (some
 * place has a stop number) that order is kept, and a place moved onto the day since slots in where
 * it adds the least driving; otherwise the shortest loop is used.
 */
export function dayRoute<T extends Point & { stopNo: number | null }>(base: Point, stops: T[]): { stops: T[]; manual: boolean } {
  const fixed = stops.filter((s) => s.stopNo !== null).sort((a, b) => a.stopNo! - b.stopNo!);
  if (!fixed.length) return { stops: visitOrder(base, stops), manual: false };
  const route = [...fixed];
  for (const s of stops.filter((x) => x.stopNo === null)) {
    let at = 0;
    let least = Infinity;
    for (let i = 0; i <= route.length; i++) {
      const prev = i ? route[i - 1] : base;
      const next = i < route.length ? route[i] : base;
      const extra = straightKm(prev, s) + straightKm(s, next) - straightKm(prev, next);
      if (extra < least) {
        least = extra;
        at = i;
      }
    }
    route.splice(at, 0, s);
  }
  return { stops: route, manual: true };
}

/** Line colours for each day on the map, picked to stand apart from the yellow pins and each other. */
export const DAY_COLOURS = ["#ff7b5c", "#4fd1c5", "#c792ea", "#f78fb3", "#9ccc65", "#82b1ff"];
export const dayColour = (day: number) => DAY_COLOURS[(day - 1) % DAY_COLOURS.length];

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

/** Days assumed when the trip has no dates yet. */
export const DEFAULT_DAYS = 3;

type Planned = { tp: TripPlace };

/**
 * The plan as everyone sees it, in the Plan tab and on the map: one entry per trip day with its
 * places in visiting order, plus the places not on any day yet.
 */
export function planDays<S extends Planned>(base: Point, shortlist: S[], datedDays: number | null) {
  const highestDay = Math.max(0, ...shortlist.map(({ tp }) => tp.day_no ?? 0));
  const dayCount = Math.min(30, datedDays ?? Math.max(DEFAULT_DAYS, highestDay));
  const days = Array.from({ length: dayCount }, (_, i) => {
    const day = i + 1;
    const onDay = shortlist
      .filter(({ tp }) => tp.day_no === day)
      .map((s) => ({ ...s, lat: s.tp.place.lat, lng: s.tp.place.lng, stopNo: s.tp.stop_no }));
    const route = dayRoute(base, onDay);
    const km = loopKm(base, route.stops);
    // How short the loop could be, so a hand-set order can say what it costs.
    const bestKm = route.manual ? loopKm(base, visitOrder(base, route.stops)) : km;
    return { day, stops: route.stops, manual: route.manual, km, bestKm, colour: dayColour(day) };
  });
  const unplanned = shortlist.filter(({ tp }) => !tp.day_no || tp.day_no > dayCount);
  return { dayCount, days, unplanned };
}

export type DayPlan<S extends Planned = Planned> = ReturnType<typeof planDays<S>>;

/**
 * Puts places that aren't on a day yet onto the day where each adds the least driving, leaving the
 * places already on days where they are. While some day has room, no day takes more than its fair
 * share. Farthest places go first so they anchor their days. When days are equally good, a middle
 * day wins over the first and last, which usually go on travelling.
 */
export function fitIntoDays(base: Point, placed: (Stop & { day: number })[], loose: Stop[], dayCount: number): Map<string, number> {
  const fit = new Map<string, number>();
  if (!loose.length || dayCount < 1) return fit;
  const byDay: Stop[][] = Array.from({ length: dayCount }, (_, i) => placed.filter((p) => p.day === i + 1));
  const fair = Math.ceil((placed.length + loose.length) / dayCount);
  const km = (stops: Stop[]) => loopKm(base, visitOrder(base, stops));
  const edge = (i: number) => (dayCount >= 3 && (i === 0 || i === dayCount - 1) ? 1 : 0);

  for (const s of [...loose].sort((a, b) => straightKm(base, b) - straightKm(base, a))) {
    const open = byDay.map((_, i) => i).filter((i) => byDay[i].length < fair);
    const choices = (open.length ? open : byDay.map((_, i) => i)).map((i) => ({
      i,
      extra: km([...byDay[i], s]) - km(byDay[i]),
    }));
    choices.sort((a, b) => a.extra - b.extra || byDay[a.i].length - byDay[b.i].length || edge(a.i) - edge(b.i) || a.i - b.i);
    byDay[choices[0].i].push(s);
    fit.set(s.id, choices[0].i + 1);
  }
  return fit;
}
