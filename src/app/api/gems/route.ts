import { type NextRequest } from "next/server";
import { cacheLife } from "next/cache";
import { OUTSIDE_USER_AGENT, readPoint, userFromRequest } from "@/lib/server-auth";
import type { Gem } from "@/lib/types";
import { km, wikidataPlaces, type Candidate } from "@/lib/wikidata";

// Explore's sights: well-known smaller places around a point, ranked by how much people look them up online.
//
// 1. Wikidata (the open database behind Wikipedia) lists notable places within the radius:
//    waterfalls, lakes, passes, valleys, temples, monasteries, forts, villages, hot springs and so on.
// 2. Wikipedia's page-view counts for the last 60 days give each one a Buzz score, together with how
//    many language editions of Wikipedia cover it.
//
// Both are free and need no API key. Results are cached for a day per area.
// YouTube's numbers are shown separately (lib/talk-server.ts): its rules don't allow mixing them into a score.

const RADII = [20, 40, 70, 100];

/** Fetch with one polite retry when Wikipedia says we're asking too fast. */
async function politeFetch(url: URL): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": OUTSIDE_USER_AGENT } });
    if (res.status !== 429 || attempt === 1) return res;
    const wait = Math.min(3, Number(res.headers.get("retry-after")) || 1);
    await new Promise((done) => setTimeout(done, wait * 1000));
  }
}

/**
 * English Wikipedia reads over the last 60 days for each title (titles joined with "|").
 * Throws when Wikipedia is busy, so a half-finished answer is never cached.
 */
async function wikipediaReads(titlesKey: string): Promise<Record<string, number>> {
  "use cache";
  cacheLife("days");

  const titles = titlesKey.split("|");
  const reads: Record<string, number> = {};
  type Body = {
    continue?: Record<string, string>;
    query?: {
      normalized?: { from: string; to: string }[];
      redirects?: { from: string; to: string }[];
      pages?: { title: string; pageviews?: Record<string, number | null> }[];
    };
  };
  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50);
    const byTitle = new Map<string, number>();
    const renames = new Map<string, string>();
    // Wikipedia returns read counts for a few pages at a time and a "continue" marker for the rest.
    let more: Record<string, string> | undefined = {};
    for (let round = 0; more && round < 12; round++) {
      const url = new URL("https://en.wikipedia.org/w/api.php");
      const params: Record<string, string> = {
        action: "query",
        prop: "pageviews",
        pvipdays: "60",
        redirects: "1",
        format: "json",
        formatversion: "2",
        titles: batch.join("|"),
        ...more,
      };
      for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
      const res = await politeFetch(url);
      if (!res.ok) throw new Error(`Wikipedia answered ${res.status}`);
      const body = (await res.json()) as Body;
      for (const n of [...(body.query?.normalized ?? []), ...(body.query?.redirects ?? [])]) renames.set(n.from, n.to);
      for (const p of body.query?.pages ?? []) {
        if (!p.pageviews) continue;
        const sum = Object.values(p.pageviews).reduce<number>((s, v) => s + (v ?? 0), 0);
        byTitle.set(p.title, Math.max(byTitle.get(p.title) ?? 0, sum));
      }
      more = body.continue;
    }
    for (const t of batch) {
      let title = t;
      for (let hop = 0; hop < 3 && renames.has(title); hop++) title = renames.get(title)!;
      reads[t] = byTitle.get(title) ?? 0;
    }
  }
  return reads;
}

/**
 * Buzz from 1 to 100: Wikipedia reads (log scale, so 1,000 reads is about 48 and 10,000 about 64)
 * plus up to 20 for how many language editions of Wikipedia cover the place.
 * Without read counts, the language editions alone rank the list.
 */
function rank(candidates: Candidate[], reads: Record<string, number> | null): Gem[] {
  const scored = candidates
    .map((g) => {
      const r = g.title && reads ? (reads[g.title] ?? 0) : null;
      const score = (r ? 16 * Math.log10(r + 1) : 0) + Math.min(g.sitelinks, 20) * (reads ? 1 : 4);
      return {
        id: g.id,
        name: g.name,
        type: g.type,
        lat: g.lat,
        lng: g.lng,
        wikiUrl: g.wikiUrl,
        reads60d: r,
        buzz: Math.max(1, Math.min(100, Math.round(score))),
      };
    })
    .sort((a, b) => b.buzz - a.buzz);

  // Two entries with the same name a few km apart (Old Goa the area and Old Goa the site): keep the first.
  return scored
    .filter((g, i) => !scored.slice(0, i).some((o) => o.name.toLowerCase() === g.name.toLowerCase() && km(o, g) < 5))
    .slice(0, 60);
}

export async function GET(request: NextRequest) {
  if (!(await userFromRequest(request))) {
    return Response.json({ error: "Sign in to explore." }, { status: 401 });
  }
  const point = readPoint(request.nextUrl.searchParams);
  if (!point) return Response.json({ error: "That spot isn't in India." }, { status: 400 });
  const radius = Number(request.nextUrl.searchParams.get("radius"));
  const radiusKm = RADII.includes(radius) ? radius : 40;

  let candidates: Candidate[];
  try {
    // Round the centre to about 1 km so nearby requests share the cache.
    candidates = await wikidataPlaces(Number(point.lat.toFixed(2)), Number(point.lng.toFixed(2)), radiusKm);
  } catch {
    return Response.json({ error: "Couldn't reach Wikidata just now. Try again in a minute." }, { status: 502 });
  }

  // Read counts for the 120 best-covered places are plenty to rank the top of the list.
  const titles = [...new Set(candidates.slice(0, 120).flatMap((g) => (g.title ? [g.title] : [])))].sort();
  let reads: Record<string, number> | null = {};
  if (titles.length > 0) {
    try {
      reads = await wikipediaReads(titles.join("|"));
    } catch {
      reads = null; // Wikipedia is busy: rank by coverage alone this time, and don't cache that.
    }
  }
  return Response.json({ gems: rank(candidates, reads), readsMissing: reads === null });
}
