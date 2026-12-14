"use client";

import { PLACE_COLUMNS } from "@/lib/columns";
import { supabase } from "@/lib/supabase";
import type { FoundPlace, Gem, Place } from "@/lib/types";

/** Calls one of our API routes as the signed-in person and returns its JSON, or throws its error text. */
export async function api<T>(path: string, failure = "Something went wrong. Try again."): Promise<T> {
  const { data } = await supabase().auth.getSession();
  const res = await fetch(path, { headers: { authorization: `Bearer ${data.session?.access_token ?? ""}` } });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? failure);
  return body;
}

/** Same place already saved under this outside id? */
async function existing(column: "osm_id" | "wikidata_id", value: string): Promise<Place | null> {
  const { data } = await supabase().from("places").select(PLACE_COLUMNS).eq(column, value).maybeSingle();
  return (data as Place | null) ?? null;
}

async function insert(row: Record<string, unknown>, key?: ["osm_id" | "wikidata_id", string]): Promise<Place> {
  const { data, error } = await supabase().from("places").insert(row).select(PLACE_COLUMNS).single();
  if (!error) return data as Place;
  // A friend saved the same place a moment ago: use theirs.
  if (error.code === "23505" && key) {
    const theirs = await existing(...key);
    if (theirs) return theirs;
  }
  throw error;
}

/** Saves a place from the India search or a map tap to the shared place list, or finds it there. */
export async function savePlace(found: FoundPlace): Promise<Place> {
  if (found.osm_id) {
    const saved = await existing("osm_id", found.osm_id);
    if (saved) return saved;
  }
  return insert(
    {
      name: found.name,
      type: found.type,
      state: found.state,
      district: found.district,
      lat: found.lat,
      lng: found.lng,
      osm_id: found.osm_id,
    },
    found.osm_id ? ["osm_id", found.osm_id] : undefined,
  );
}

/** Saves a Wikidata place (a sight from Explore or a typed suggestion) to the shared place list, or finds it there. */
export async function saveGem(gem: Pick<Gem, "id" | "name" | "type" | "lat" | "lng"> & { buzz?: number }): Promise<Place> {
  const saved = await existing("wikidata_id", gem.id);
  if (saved) return saved;
  return insert(
    {
      name: gem.name.slice(0, 120),
      type: gem.type.slice(0, 30),
      lat: gem.lat,
      lng: gem.lng,
      wikidata_id: gem.id,
      hype_score: gem.buzz ?? null,
    },
    ["wikidata_id", gem.id],
  );
}
