"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/places";
import { errorText } from "@/lib/supabase";
import type { Gem } from "@/lib/types";

export const GEM_RADII = [20, 40, 70, 100] as const;

/** Kinds of place grouped into a few filters a group of friends would actually use. */
export const GEM_GROUPS: { id: string; label: string; types: string[] }[] = [
  { id: "water", label: "Falls, lakes, beaches", types: ["Waterfall", "Lake", "Beach", "Hot spring", "Island"] },
  { id: "hills", label: "Passes, valleys, views", types: ["Mountain pass", "Valley", "Viewpoint", "Hill station", "Trek", "Cave"] },
  { id: "villages", label: "Villages, towns", types: ["Village", "Town"] },
  { id: "faith", label: "Temples, monasteries", types: ["Temple", "Church", "Mosque", "Monastery"] },
  { id: "heritage", label: "Forts, palaces, museums", types: ["Fort", "Castle", "Palace", "Monument", "Heritage", "Museum", "Landmark"] },
  { id: "nature", label: "Parks, wildlife", types: ["National park", "Nature reserve", "Park", "Garden"] },
];

export type GemFilter = {
  group: string; // "all" or a GEM_GROUPS id
  /** famous: most talked about first. quiet: places people know but crowds mostly skip. */
  mode: "famous" | "quiet";
};

/** Buzz below this counts as lesser known. Rohtang Pass is 84, Bhrigu Lake 51, Rehala Falls 32. */
const QUIET_BELOW = 55;

export function inGroup(gem: Gem, group: string) {
  return group === "all" || (GEM_GROUPS.find((g) => g.id === group)?.types.includes(gem.type) ?? false);
}

export function filterGems(gems: Gem[], filter: GemFilter): Gem[] {
  return gems.filter((g) => inGroup(g, filter.group) && (filter.mode === "famous" || (g.buzz < QUIET_BELOW && g.buzz >= 15)));
}

type Area = { lat: number; lng: number; radiusKm: number };
type Result = { key: string; gems?: Gem[]; readsMissing?: boolean; error?: string };

const loaded = new Map<string, Result>();

/** Hidden gems around a point, from our /api/gems route. Pass null to load nothing (tab closed). */
export function useGems(area: Area | null) {
  const key = area ? `${area.lat.toFixed(3)},${area.lng.toFixed(3)},${area.radiusKm}` : null;
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);
  const lat = area?.lat;
  const lng = area?.lng;
  const radiusKm = area?.radiusKm;

  useEffect(() => {
    if (!key || lat === undefined || lng === undefined || radiusKm === undefined) return;
    const done = loaded.get(key);
    let live = true;
    (done ? Promise.resolve(done) : fetchGems(key, lat, lng, radiusKm)).then((r) => {
      if (live) setResult(r);
    });
    return () => {
      live = false;
    };
  }, [key, lat, lng, radiusKm, attempt]);

  const current = result?.key === key ? result : null;
  return {
    loading: !!key && !current,
    gems: current?.gems ?? [],
    readsMissing: current?.readsMissing ?? false,
    error: current?.error ?? null,
    retry: () => {
      if (key) loaded.delete(key);
      setResult(null);
      setAttempt((n) => n + 1);
    },
  };
}

async function fetchGems(key: string, lat: number, lng: number, radiusKm: number): Promise<Result> {
  try {
    const body = await api<{ gems: Gem[]; readsMissing: boolean }>(
      `/api/gems?lat=${lat.toFixed(4)}&lng=${lng.toFixed(4)}&radius=${radiusKm}`,
      "Couldn't load hidden gems. Try again.",
    );
    const r = { key, gems: body.gems, readsMissing: body.readsMissing };
    if (!body.readsMissing) loaded.set(key, r);
    return r;
  } catch (err) {
    return { key, error: errorText(err) };
  }
}
