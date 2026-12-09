// Rough distance and drive-time maths for the MVP, as the design doc describes:
// road distance is straight-line x 1.4, hill roads average about 28 km/h and plains about 40 km/h.
// Later this is replaced by a real routing API (Google Distance Matrix or Ola Maps).

type Point = { lat: number; lng: number };

const HILL_STATES = new Set([
  "Himachal Pradesh",
  "Uttarakhand",
  "Ladakh",
  "Jammu and Kashmir",
  "Sikkim",
  "Arunachal Pradesh",
  "Meghalaya",
  "Nagaland",
  "Mizoram",
  "Manipur",
]);

export function straightKm(a: Point, b: Point): number {
  const R = 6371;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function roadKm(a: Point, b: Point): number {
  return Math.round(straightKm(a, b) * 1.4);
}

export function isHilly(place: { state: string | null; district: string | null }): boolean {
  return HILL_STATES.has(place.state ?? "") || place.district === "Darjeeling";
}

export function driveTime(km: number, hilly: boolean): string {
  const hours = km / (hilly ? 28 : 40);
  if (hours < 1) return `${Math.max(10, Math.round((hours * 60) / 5) * 5)} min`;
  return `${Math.round(hours * 2) / 2} h`;
}

/** The easiest way to reach a place from the main destination. */
export function localWay(km: number, type: string): string {
  if (type === "Trek") return "Cab to the trailhead, then walk";
  if (km <= 8) return "Walk or auto";
  if (km <= 40) return "Scooter rental or shared cab";
  if (km <= 90) return "Cab day trip";
  return "Overnight stop";
}
