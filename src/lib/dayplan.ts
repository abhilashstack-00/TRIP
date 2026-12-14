// The trip as one journey: its places in order, day by day. Each day starts where the day before
// ended (that's where the group sleeps), so nothing loops back to the main destination.
// Distances use the same rough maths as the rest of the app (see geo.ts).

import { roadKm, straightKm } from "./geo";
import { isStay } from "./placekinds";
import type { TripPlace } from "./types";

type Point = { lat: number; lng: number };
type Stop = Point & { id: string };
/** A place on a day; `stay` marks a hotel or other place to sleep, which ends the day. */
type Ordered = Point & { stopNo: number | null; stay?: boolean };

/** Straight-line km, where a missing end (the trip's start or finish, open either way) costs nothing. */
const gap = (a: Point | null, b: Point | null) => (a && b ? straightKm(a, b) : 0);

const middleOf = (points: Point[]): Point => ({
  lat: points.reduce((s, p) => s + p.lat, 0) / points.length,
  lng: points.reduce((s, p) => s + p.lng, 0) / points.length,
});

/** Up to this many places, the shortest path is found exactly; beyond it, a good one. */
const EXACT_UP_TO = 10;

/**
 * The order to visit places in so the drive is as short as possible: starting from `from` (where
 * the day starts; anywhere when null), through every place, and heading on towards `to` (where the
 * trip goes next; nowhere in particular when null). Exact for up to 10 places; for more,
 * nearest-first improved by untangling crossed legs.
 */
export function visitOrder<T extends Point>(stops: T[], from: Point | null, to: Point | null): T[] {
  if (stops.length < 2) return [...stops];
  return stops.length <= EXACT_UP_TO ? shortestPath(stops, from, to) : untangle(nearestFirst(stops, from, to), from, to);
}

/** Held-Karp: the exact shortest path from `from` through every stop, plus the way on to `to`. */
function shortestPath<T extends Point>(stops: T[], from: Point | null, to: Point | null): T[] {
  const n = stops.length;
  const legs = stops.map((a) => stops.map((b) => straightKm(a, b)));
  const full = (1 << n) - 1;
  const cost = Array.from({ length: 1 << n }, () => new Array<number>(n).fill(Infinity));
  const prev = Array.from({ length: 1 << n }, () => new Array<number>(n).fill(-1));
  for (let j = 0; j < n; j++) cost[1 << j][j] = gap(from, stops[j]);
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
    if (cost[full][j] + gap(stops[j], to) < cost[full][last] + gap(stops[last], to) - 1e-9) last = j;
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

/** Always the nearest place not yet visited, starting from `from` (or the place farthest from `to`). */
function nearestFirst<T extends Point>(stops: T[], from: Point | null, to: Point | null): T[] {
  const left = [...stops];
  const order: T[] = [];
  let here: Point | null = from;
  if (!here) {
    let first = 0;
    if (to) left.forEach((p, i) => (straightKm(to, p) > straightKm(to, left[first]) ? (first = i) : null));
    here = left[first];
    order.push(left.splice(first, 1)[0]);
  }
  while (left.length) {
    let best = 0;
    left.forEach((p, i) => {
      if (straightKm(here!, p) < straightKm(here!, left[best])) best = i;
    });
    here = left[best];
    order.push(left.splice(best, 1)[0]);
  }
  return order;
}

/** 2-opt: reverse any stretch of the path that makes two legs cross, until none is left. */
function untangle<T extends Point>(order: T[], from: Point | null, to: Point | null): T[] {
  const route: (Point | null)[] = [from, ...order, to];
  for (let better = true, rounds = 0; better && rounds < 50; rounds++) {
    better = false;
    for (let i = 1; i < route.length - 2; i++) {
      for (let k = i + 1; k < route.length - 1; k++) {
        const now = gap(route[i - 1], route[i]) + gap(route[k], route[k + 1]);
        const swapped = gap(route[i - 1], route[k]) + gap(route[i], route[k + 1]);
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
 * The auto order for a day: the shortest path from `from` through its sights, ending at the day's
 * stay (where the group sleeps) when it has one, then on towards `to`.
 */
function autoOrder<T extends Ordered>(stops: T[], from: Point | null, to: Point | null): T[] {
  const stays = stops.filter((s) => s.stay);
  if (!stays.length || stays.length === stops.length) return visitOrder(stops, from, to);
  const sights = visitOrder(
    stops.filter((s) => !s.stay),
    from,
    stays.length === 1 ? stays[0] : middleOf(stays),
  );
  return [...sights, ...visitOrder(stays, sights[sights.length - 1], to)];
}

/**
 * A day's places in the order they'll be visited. If anyone has set an order for the day (some
 * place has a stop number) that order is kept, and a place moved onto the day since slots in where
 * it adds the least driving (a stay goes last); otherwise the auto order is used.
 */
export function dayRoute<T extends Ordered>(stops: T[], from: Point | null, to: Point | null): { stops: T[]; manual: boolean } {
  const fixed = stops.filter((s) => s.stopNo !== null).sort((a, b) => a.stopNo! - b.stopNo!);
  if (!fixed.length) return { stops: autoOrder(stops, from, to), manual: false };
  const route = [...fixed];
  for (const s of stops.filter((x) => x.stopNo === null)) {
    if (s.stay) {
      route.push(s);
      continue;
    }
    let at = 0;
    let least = Infinity;
    for (let i = 0; i <= route.length; i++) {
      const prev = i ? route[i - 1] : from;
      const next = i < route.length ? route[i] : to;
      const extra = gap(prev, s) + gap(s, next) - gap(prev, next);
      if (extra < least) {
        least = extra;
        at = i;
      }
    }
    route.splice(at, 0, s);
  }
  return { stops: route, manual: true };
}

/** Road km from `from` (if the day starts somewhere) through each place in order. */
export function pathKm(from: Point | null, ordered: Point[]): number {
  let km = 0;
  let here = from;
  for (const p of ordered) {
    if (here) km += roadKm(here, p);
    here = p;
  }
  return km;
}

/**
 * Chains the days into one journey: each day starts at the last place of the most recent day with
 * places, and heads towards the middle of the next day's places.
 */
function chainDays<T extends Ordered>(byDay: T[][]) {
  let from: T | null = null;
  return byDay.map((onDay, i) => {
    const next = byDay.slice(i + 1).find((d) => d.length);
    const to = next ? middleOf(next) : null;
    const start = from;
    const route = dayRoute(onDay, start, to);
    const km = pathKm(start, route.stops);
    // What a hand-set order costs, counting the way on to the next day too.
    let saveKm = 0;
    if (route.manual) {
      const best = autoOrder(route.stops, start, to);
      const onward = (order: T[]) => (to ? roadKm(order[order.length - 1], to) : 0);
      saveKm = Math.max(0, km + onward(route.stops) - pathKm(start, best) - onward(best));
    }
    if (route.stops.length) from = route.stops[route.stops.length - 1];
    return { stops: route.stops, manual: route.manual, km, saveKm, from: start };
  });
}

/**
 * Splits places into days for the whole trip: one shortest path through all of them, cut into a
 * run per day so the driving is spread evenly, with no day holding more than its fair share. The
 * first and last days count heavier, so they come out lighter: they usually go on travelling. The
 * path starts at the end nearer `startNear` (where the group arrives). Returns each place's day.
 */
export function autoPlan(stops: Stop[], days: number, startNear: Point | null): Map<string, number> {
  const plan = new Map<string, number>();
  if (!stops.length || days < 1) return plan;

  let path = visitOrder(stops, null, null);
  if (startNear && straightKm(startNear, path[path.length - 1]) < straightKm(startNear, path[0])) path = path.reverse();

  const n = path.length;
  const groups = Math.min(days, n);
  const most = Math.ceil(n / groups);
  // Driving on a day covering path[i..j): from the last place of the day before, through to path[j-1].
  const dayKm = (i: number, j: number) => pathKm(i ? path[i - 1] : null, path.slice(i, j));
  const weight = (g: number) => (groups >= 3 && (g === 1 || g === groups) ? 2 : 1);
  const best = Array.from({ length: groups + 1 }, () => new Array<number>(n + 1).fill(Infinity));
  const cutAt = Array.from({ length: groups + 1 }, () => new Array<number>(n + 1).fill(-1));
  best[0][0] = 0;
  for (let g = 1; g <= groups; g++) {
    for (let j = 1; j <= n; j++) {
      for (let i = Math.max(0, j - most); i < j; i++) {
        if (best[g - 1][i] === Infinity) continue;
        const km = dayKm(i, j);
        const cost = best[g - 1][i] + weight(g) * km * km;
        if (cost < best[g][j]) {
          best[g][j] = cost;
          cutAt[g][j] = i;
        }
      }
    }
  }
  for (let g = groups, j = n; g > 0; g--) {
    const i = cutAt[g][j];
    path.slice(i, j).forEach((s) => plan.set(s.id, g));
    j = i;
  }
  return plan;
}

/** Line colours for each day on the map, picked to stand apart from the yellow pins and each other. */
// Deep enough to stand out on the light map and the cream page.
export const DAY_COLOURS = ["#e4572e", "#0e8f82", "#c2367a", "#2f6fd6", "#4e8a17", "#b86e00"];
export const dayColour = (day: number) => DAY_COLOURS[(day - 1) % DAY_COLOURS.length];

/** Days assumed when the trip has no dates yet. */
export const DEFAULT_DAYS = 3;

type Planned = { tp: TripPlace };

/**
 * The plan as everyone sees it, in the Plan tab and on the map: one entry per trip day with its
 * places in visiting order and the place it starts from, plus the places not on any day yet.
 */
export function planDays<S extends Planned>(shortlist: S[], datedDays: number | null) {
  const highestDay = Math.max(0, ...shortlist.map(({ tp }) => tp.day_no ?? 0));
  const dayCount = Math.min(30, datedDays ?? Math.max(DEFAULT_DAYS, highestDay));
  const byDay = Array.from({ length: dayCount }, (_, i) =>
    shortlist
      .filter(({ tp }) => tp.day_no === i + 1)
      .map((s) => ({ ...s, lat: s.tp.place.lat, lng: s.tp.place.lng, stopNo: s.tp.stop_no, stay: isStay(s.tp.place.type) })),
  );
  const days = chainDays(byDay).map((d, i) => ({ day: i + 1, ...d, colour: dayColour(i + 1) }));
  const unplanned = shortlist.filter(({ tp }) => !tp.day_no || tp.day_no > dayCount);
  return { dayCount, days, unplanned };
}

export type DayPlan<S extends Planned = Planned> = ReturnType<typeof planDays<S>>;

/**
 * Puts places that aren't on a day yet onto the day where each adds the least driving to the whole
 * journey, leaving the places already on days where they are. While some day has room, no day
 * takes more than its fair share. Far-flung places go first so they anchor their days. When days
 * are equally good, a middle day wins over the first and last, which usually go on travelling.
 */
export function fitIntoDays(
  placed: (Stop & { day: number; stopNo: number | null })[],
  loose: Stop[],
  dayCount: number,
): Map<string, number> {
  const fit = new Map<string, number>();
  if (!loose.length || dayCount < 1) return fit;
  const byDay: (Stop & { stopNo: number | null })[][] = Array.from({ length: dayCount }, (_, i) =>
    placed.filter((p) => p.day === i + 1),
  );
  const fair = Math.ceil((placed.length + loose.length) / dayCount);
  const journeyKm = (days: Ordered[][]) => chainDays(days).reduce((s, d) => s + d.km, 0);
  const edge = (i: number) => (dayCount >= 3 && (i === 0 || i === dayCount - 1) ? 1 : 0);
  const middle = middleOf([...placed, ...loose]);

  for (const s of [...loose].sort((a, b) => straightKm(middle, b) - straightKm(middle, a))) {
    const added = { ...s, stopNo: null };
    const now = journeyKm(byDay);
    const open = byDay.map((_, i) => i).filter((i) => byDay[i].length < fair);
    const choices = (open.length ? open : byDay.map((_, i) => i)).map((i) => ({
      i,
      extra: journeyKm(byDay.map((d, k) => (k === i ? [...d, added] : d))) - now,
    }));
    choices.sort((a, b) => a.extra - b.extra || byDay[a.i].length - byDay[b.i].length || edge(a.i) - edge(b.i) || a.i - b.i);
    byDay[choices[0].i].push(added);
    fit.set(s.id, choices[0].i + 1);
  }
  return fit;
}
