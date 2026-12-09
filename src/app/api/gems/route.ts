import { type NextRequest } from "next/server";
import { cacheLife } from "next/cache";
import { OUTSIDE_USER_AGENT, readPoint, userFromRequest } from "@/lib/server-auth";
import type { Gem } from "@/lib/types";

// Hidden gems: well-known smaller places around a point, ranked by how much people look them up online.
//
// 1. Wikidata (the open database behind Wikipedia) lists notable places within the radius:
//    waterfalls, lakes, passes, valleys, temples, monasteries, forts, villages, hot springs and so on.
// 2. Wikipedia's page-view counts for the last 60 days give each one a Buzz score, together with how
//    many language editions of Wikipedia cover it.
//
// Both are free and need no API key. Results are cached for a day per area.
// YouTube and Reddit buzz can be layered on later; they need API keys.

// Wikidata classes we treat as places a group might visit, and the label we show for each.
// Listed from most to least specific: when a place matches several, the first one wins,
// so a basilica shows as a church rather than as a generic temple.
const KINDS: Record<string, string> = {
  Q34038: "Waterfall",
  Q23397: "Lake",
  Q131681: "Lake",
  Q133056: "Mountain pass",
  Q39816: "Valley",
  Q747207: "Hill station",
  Q532: "Village",
  Q16970: "Church",
  Q32815: "Mosque",
  Q44613: "Monastery",
  Q842402: "Temple",
  Q57821: "Fort",
  Q1785071: "Fort",
  Q23413: "Castle",
  Q16560: "Palace",
  Q4989906: "Monument",
  Q1081138: "Heritage",
  Q839954: "Heritage",
  Q46169: "National park",
  Q473972: "Nature reserve",
  Q177380: "Hot spring",
  Q40080: "Beach",
  Q23442: "Island",
  Q35509: "Cave",
  Q33506: "Museum",
  Q2143825: "Trek",
  Q22698: "Park",
  Q1107656: "Garden",
  Q1440300: "Viewpoint",
  Q44539: "Temple",
  Q570116: "Attraction",
  Q2319498: "Landmark",
};
const KIND_ORDER = Object.keys(KINDS);

const RADII = [20, 40, 70, 100];

type Binding = Record<string, { value: string } | undefined>;

function sparql(lat: number, lng: number, radiusKm: number): string {
  const classes = Object.keys(KINDS)
    .map((q) => `wd:${q}`)
    .join(" ");
  return `
SELECT ?place ?placeLabel ?coord ?sitelinks ?article (GROUP_CONCAT(DISTINCT ?cls) AS ?kinds) WHERE {
  SERVICE wikibase:around {
    ?place wdt:P625 ?coord.
    bd:serviceParam wikibase:center "Point(${lng} ${lat})"^^geo:wktLiteral.
    bd:serviceParam wikibase:radius "${radiusKm}".
  }
  VALUES ?cls { ${classes} }
  ?place wdt:P31/wdt:P279? ?cls.
  ?place wdt:P17 wd:Q668.
  ?place wikibase:sitelinks ?sitelinks.
  OPTIONAL { ?article schema:about ?place; schema:isPartOf <https://en.wikipedia.org/>. }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}
GROUP BY ?place ?placeLabel ?coord ?sitelinks ?article
ORDER BY DESC(?sitelinks)
LIMIT 250`;
}

/** Point(lng lat) to numbers. */
function parsePoint(wkt: string): { lat: number; lng: number } | null {
  const m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(wkt);
  return m ? { lng: Number(m[1]), lat: Number(m[2]) } : null;
}

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (x: number) => (x * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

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

type Candidate = Omit<Gem, "buzz" | "reads60d"> & { sitelinks: number; title: string | null };

/** Notable places around a point, from Wikidata. Cached for a day per area. */
async function wikidataPlaces(lat: number, lng: number, radiusKm: number): Promise<Candidate[]> {
  "use cache";
  cacheLife("days");

  const res = await fetch("https://query.wikidata.org/sparql", {
    method: "POST",
    headers: {
      "User-Agent": OUTSIDE_USER_AGENT,
      Accept: "application/sparql-results+json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ query: sparql(lat, lng, radiusKm) }),
  });
  if (!res.ok) throw new Error(`Wikidata answered ${res.status}`);
  const rows = ((await res.json()) as { results: { bindings: Binding[] } }).results.bindings;

  const raw: Candidate[] = [];
  for (const r of rows) {
    const id = r.place?.value.split("/").pop() ?? "";
    if (raw.some((x) => x.id === id)) continue; // an entry with two map positions comes back twice
    const name = r.placeLabel?.value ?? "";
    const point = parsePoint(r.coord?.value ?? "");
    const matched = (r.kinds?.value ?? "").split(" ").map((uri) => uri.split("/").pop() ?? "");
    const best = KIND_ORDER.find((q) => matched.includes(q));
    const type = best ? KINDS[best] : "Place";
    const article = r.article?.value ?? null;
    if (!id || !point || !name || /^Q\d+$/.test(name)) continue; // no English name
    const sitelinks = Number(r.sitelinks?.value ?? 0);
    if (type === "Village" && !article) continue; // thousands of census villages; keep the written-about ones
    if (!article && sitelinks < 3) continue; // places almost nobody has written about
    const settlement = type === "Village" || type === "Hill station";
    if (settlement && km({ lat, lng }, point) < 2) continue; // the town at the centre itself
    raw.push({
      id,
      // "Tosh, Himachal Pradesh" reads better as "Tosh"; other names keep their full form.
      name: settlement ? name.split(",")[0].trim() : name,
      type,
      lat: point.lat,
      lng: point.lng,
      wikiUrl: article,
      sitelinks,
      title: article ? decodeURIComponent(article.split("/wiki/")[1] ?? "").replace(/_/g, " ") : null,
    });
  }

  // The same place is sometimes in Wikidata twice (Bhrigu Lake and Brighu Lake): keep the better-known one.
  return raw.filter(
    (g, i) =>
      !raw.some(
        (o, j) => j !== i && o.type === g.type && km(o, g) < 1.5 && (o.sitelinks > g.sitelinks || (o.sitelinks === g.sitelinks && j < i)),
      ),
  );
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
    return Response.json({ error: "Sign in to see hidden gems." }, { status: 401 });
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
