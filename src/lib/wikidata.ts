import "server-only";
import { cacheLife } from "next/cache";
import { OUTSIDE_USER_AGENT } from "@/lib/server-auth";
import type { Gem } from "@/lib/types";

// Notable places around a point, from Wikidata (the open database behind Wikipedia), through its free
// query service. Used by Explore's sights and by the place suggestions shown while typing. Cached for a day
// per area, so each area costs one query a day however many people search it.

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
  // Many Indian towns (Murdeshwar, Kasol, Bir) are filed only as a "human settlement".
  Q3957: "Town",
  Q486972: "Town",
};
const KIND_ORDER = Object.keys(KINDS);

type Binding = Record<string, { value: string } | undefined>;

function sparql(lat: number, lng: number, radiusKm: number): string {
  const classes = Object.keys(KINDS)
    .map((q) => `wd:${q}`)
    .join(" ");
  return `
SELECT ?place ?placeLabel ?coord ?sitelinks ?article (GROUP_CONCAT(DISTINCT ?cls) AS ?kinds)
       (GROUP_CONCAT(DISTINCT ?alt; separator="|") AS ?alts) WHERE {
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
  OPTIONAL { ?place skos:altLabel ?alt. FILTER(LANG(?alt) = "en") }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}
GROUP BY ?place ?placeLabel ?coord ?sitelinks ?article
ORDER BY DESC(?sitelinks)
LIMIT 400`;
}

/**
 * Other English spellings of a place: its English Wikipedia title (often the common spelling, such as
 * Murudeshwar for Murdeshwar) and Wikidata's alternative labels.
 */
function spellings(name: string, article: string | null, alts: string): string[] {
  const title = article ? decodeURIComponent(article.split("/wiki/")[1] ?? "").replace(/_/g, " ").replace(/ \(.*\)$/, "") : "";
  const all = [title, ...alts.split("|").map((a) => a.replace(/^Category:/, ""))]
    .map((a) => a.split(",")[0].trim())
    .filter((a) => a && a.length <= 60 && !a.includes(":") && a.toLowerCase() !== name.toLowerCase());
  return [...new Set(all)].slice(0, 6);
}

/** Point(lng lat) to numbers. */
function parsePoint(wkt: string): { lat: number; lng: number } | null {
  const m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(wkt);
  return m ? { lng: Number(m[1]), lat: Number(m[2]) } : null;
}

export function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (x: number) => (x * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export type Candidate = Omit<Gem, "buzz" | "reads60d"> & {
  sitelinks: number;
  title: string | null;
  /** Other English spellings, such as Murudeshwara for Murdeshwar. */
  aliases: string[];
};

/** Notable places around a point, from Wikidata. Cached for a day per area. */
export async function wikidataPlaces(lat: number, lng: number, radiusKm: number): Promise<Candidate[]> {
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
    if ((type === "Village" || type === "Town") && !article) continue; // thousands of census villages; keep the written-about ones
    if (!article && sitelinks < 3) continue; // places almost nobody has written about
    const settlement = type === "Village" || type === "Hill station" || type === "Town";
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
      aliases: spellings(name, article, r.alts?.value ?? ""),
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

