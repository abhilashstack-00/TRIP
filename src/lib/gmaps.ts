// Google Maps links: directions, a search for a place, and the map box shown inside our page. None needs a
// key or account. On a phone with the Google Maps app the links open the app, otherwise the website.

type Point = { lat: number; lng: number };

const at = (p: Point) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

/** Google Maps takes up to 9 stops on the way in one link, then the destination. */
const MOST_STOPS = 10;

/**
 * Directions from wherever the phone is now through `stops` in order (Google Maps starts from your
 * location when no start is given), so on the trip each morning starts from where you are.
 * A day with more than 10 places gets its first 10.
 */
export function directionsUrl(stops: Point[]): string {
  const shown = stops.slice(0, MOST_STOPS);
  const params = new URLSearchParams({ api: "1", travelmode: "driving", destination: at(shown[shown.length - 1]) });
  if (shown.length > 1) params.set("waypoints", shown.slice(0, -1).map(at).join("|"));
  return `https://www.google.com/maps/dir/?${params}`;
}

/**
 * The whole trip as a Google Maps route through `places` in order, from the first to the last. A link
 * takes 11 places, so a longer trip gets more links, each starting where the one before ended.
 * Well-known places go by name, so Google shows them by name; hotels, cafes and pinned spots go by their
 * exact position, since another place could share their name. (Directions for a day always use positions.)
 */
export function tripUrls(places: (Point & { name: string; wikidata_id: string | null })[]): string[] {
  const stops = places.map((p) => (p.wikidata_id ? `${p.name.replace(/\|/g, " ")}, India` : at(p)));
  const urls: string[] = [];
  for (let i = 0; i < stops.length - 1; i += MOST_STOPS) {
    const part = stops.slice(i, i + MOST_STOPS + 1);
    const params = new URLSearchParams({ api: "1", travelmode: "driving", origin: part[0], destination: part[part.length - 1] });
    if (part.length > 2) params.set("waypoints", part.slice(1, -1).join("|"));
    urls.push(`https://www.google.com/maps/dir/?${params}`);
  }
  return urls;
}

const named = (name: string, near: (string | null)[]) => [name, ...near].filter(Boolean).join(", ");

/** A Google Maps search for a named place, where its reviews, photos and prices are. */
export function searchUrl(name: string, near: (string | null)[]): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(named(name, near))}`;
}

/**
 * Google's own map of a place to show in an iframe, with a card of its stars and number of reviews.
 * It leads to the same box as "Embed a map" in Google Maps, but Google doesn't document building the link
 * like this, so it could change. The area and the centre help Google pick the right place of that name;
 * when several still fit it shows a pin for each, and tapping one opens its card.
 */
export function mapBoxUrl(place: Point & { name: string }, near: (string | null)[]): string {
  const params = new URLSearchParams({ q: named(place.name, near), ll: at(place), z: "15", hl: "en", output: "embed" });
  return `https://www.google.com/maps?${params}`;
}
