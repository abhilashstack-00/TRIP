"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/places";
import { supabase } from "@/lib/supabase";

// Real roads between the trip's places, for the map lines and the km. Saved legs come from the
// route_legs table (shared by everyone); a leg nobody has asked for yet is fetched through
// /api/road, one at a time and spaced out (the free routing services ask for light use), then saved.
// Until a leg arrives, or if no road is found, the app falls back to its straight-line guess.

type Point = { lat: number; lng: number };

/** A road between two places: its km and its shape, running from the key's first end to its second. */
export type RoadLeg = { km: number; minutes: number; path: [number, number][] };

const SPACING_MS = 1600;

const end = (p: Point) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;

/** The saved name for the road between a and b (the same either way round), and whether a→b runs backwards along it. */
export function legKey(a: Point, b: Point): { key: string; flipped: boolean } {
  const [x, y] = [end(a), end(b)];
  return x <= y ? { key: `${x}>${y}`, flipped: false } : { key: `${y}>${x}`, flipped: true };
}

/** The road from a to b, oriented that way round, if it has arrived. */
export function roadFor(roads: Map<string, RoadLeg>, a: Point, b: Point): RoadLeg | null {
  const { key, flipped } = legKey(a, b);
  const leg = roads.get(key);
  if (!leg) return null;
  return flipped ? { ...leg, path: [...leg.path].reverse() } : leg;
}

/** Google's encoded polyline format (precision 5), as both routing services send it. */
export function decodePath(text: string): [number, number][] {
  const points: [number, number][] = [];
  let i = 0;
  let lat = 0;
  let lng = 0;
  while (i < text.length) {
    for (let which = 0; which < 2; which++) {
      let shift = 0;
      let result = 0;
      let byte: number;
      do {
        byte = text.charCodeAt(i++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20 && i < text.length);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (which === 0) lat += delta;
      else lng += delta;
    }
    points.push([lat / 1e5, lng / 1e5]);
  }
  return points;
}

type Saved = { key: string; km: number; minutes: number; path: string };
const toLeg = (row: { km: number | string; minutes: number; path: string }): RoadLeg => ({
  km: Number(row.km),
  minutes: Number(row.minutes),
  path: decodePath(row.path),
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The roads for every pair of places in `pairs`, filling in as they arrive. Asks for each pair at
 * most once per visit; a pair with no road stays a straight-line guess until the page is reloaded.
 */
export function useRoads(pairs: [Point, Point][]): Map<string, RoadLeg> {
  const [roads, setRoads] = useState<Map<string, RoadLeg>>(() => new Map());
  const work = useRef({ wanted: [] as string[], checked: new Set<string>(), asked: new Set<string>(), running: false, alive: true });
  const wanted = [...new Set(pairs.map(([a, b]) => legKey(a, b).key))].sort().join("|");

  useEffect(() => {
    const w = work.current;
    w.alive = true;
    return () => {
      w.alive = false;
    };
  }, []);

  useEffect(() => {
    const w = work.current;
    w.wanted = wanted ? wanted.split("|") : [];
    if (w.running) return; // The loop already running picks up the new list.
    w.running = true;
    (async () => {
      try {
        while (w.alive) {
          // Saved legs first, in one go.
          const unchecked = w.wanted.filter((k) => !w.checked.has(k));
          if (unchecked.length) {
            unchecked.forEach((k) => w.checked.add(k));
            const { data } = await supabase().from("route_legs").select("key, km, minutes, path").in("key", unchecked);
            const saved = (data ?? []) as Saved[];
            saved.forEach((row) => w.asked.add(row.key));
            if (saved.length) setRoads((cur) => new Map([...cur, ...saved.map((row) => [row.key, toLeg(row)] as const)]));
          }
          // Then the next leg nobody has saved, from the routing service.
          const next = w.wanted.find((k) => !w.asked.has(k));
          if (!next) {
            if (w.wanted.every((k) => w.checked.has(k))) break;
            continue;
          }
          w.asked.add(next);
          const [from, to] = next.split(">");
          try {
            const { road } = await api<{ road: { km: number; minutes: number; path: string; source: string } }>(
              `/api/road?from=${from}&to=${to}`,
            );
            const row = { key: next, km: Math.round(road.km * 10) / 10, minutes: Math.round(road.minutes), path: road.path, source: road.source };
            setRoads((cur) => new Map(cur).set(next, toLeg(row)));
            // Save it for everyone. If a friend saved it a moment ago, theirs stays.
            await supabase().from("route_legs").upsert(row, { onConflict: "key", ignoreDuplicates: true });
          } catch {
            // No road found or the service is busy: this leg stays a straight-line guess for now.
          }
          await sleep(SPACING_MS);
        }
      } finally {
        w.running = false;
      }
    })();
  }, [wanted]);

  return roads;
}
