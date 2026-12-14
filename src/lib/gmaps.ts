// Links that open Google Maps with driving directions. They need no key or account: on a phone with
// the Google Maps app they open the app, otherwise the Google Maps website.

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

/** A Google Maps search for a named place, where its reviews, photos and prices are. */
export function searchUrl(name: string, near: (string | null)[]): string {
  const query = [name, ...near].filter(Boolean).join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}
