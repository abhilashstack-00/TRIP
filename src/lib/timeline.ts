// Clock times for a day of the plan: when you leave, how long each drive takes, when you reach and
// leave each place, a lunch break, and sunset. Everything is in minutes after midnight, India time.
// The numbers are rules of thumb (see VISIT_MINUTES), not opening hours: OpenStreetMap rarely has
// opening hours for Indian places, and guessing which map feature a place is gets it wrong too often.

import { isStay } from "./placekinds";

/** About how long a visit takes, by the place's type. Anything not listed gets DEFAULT_VISIT. */
const VISIT_MINUTES: Record<string, number> = {
  Viewpoint: 45,
  Landmark: 45,
  Church: 45,
  Mosque: 45,
  "Mountain pass": 60,
  Monument: 60,
  Temple: 60,
  Monastery: 60,
  Cafe: 60,
  Food: 60,
  Restaurant: 60,
  "Pinned spot": 60,
  Place: 60,
  Lake: 75,
  Cave: 75,
  Garden: 75,
  Waterfall: 90,
  "Hot spring": 90,
  Park: 90,
  Palace: 90,
  Castle: 90,
  Fort: 90,
  Heritage: 90,
  Village: 90,
  Area: 90,
  Attraction: 90,
  Museum: 120,
  Valley: 120,
  Town: 120,
  Beach: 150,
  "Hill station": 150,
  "Nature reserve": 150,
  Island: 180,
  "National park": 180,
  City: 180,
  Trek: 240,
};
const DEFAULT_VISIT = 75;

/** Places best seen in daylight: the timeline warns when you'd reach one around or after sunset. */
const OUTDOORS = new Set([
  "Viewpoint",
  "Mountain pass",
  "Waterfall",
  "Lake",
  "Hot spring",
  "Cave",
  "Garden",
  "Park",
  "Beach",
  "Island",
  "Valley",
  "Nature reserve",
  "National park",
  "Trek",
  "Fort",
  "Castle",
  "Heritage",
  "Monument",
]);

/** Places with somewhere to eat: reach one around lunchtime and lunch happens there. */
const FOOD_PLACES = new Set(["Town", "City", "Village", "Beach", "Hill station", "Island", "Area", "Cafe", "Food", "Restaurant"]);

export const DAY_START_DEFAULT = 8 * 60;
/** The start times the group can pick: 5:00 AM to 11:00 AM, every half hour. */
export const DAY_START_CHOICES = Array.from({ length: 13 }, (_, i) => 5 * 60 + i * 30);

const LUNCH_FROM = 12 * 60 + 30;
/** Reaching a town, beach or cafe from this time on means lunch there. */
const LUNCH_THERE_FROM = 11 * 60 + 30;
/** Extra time a visit takes when lunch happens there. */
const LUNCH_THERE_MINUTES = 45;
const LUNCH_UNTIL = 15 * 60 + 30;
const LUNCH_MINUTES = 60;
/** A day still going after this gets a "long day" warning. */
const LATE = 21 * 60;

/** A hotel or other stay takes no time: the day's clock stops at check-in. */
export function visitMinutes(type: string): number {
  return isStay(type) ? 0 : (VISIT_MINUTES[type] ?? DEFAULT_VISIT);
}

/**
 * Minutes on the road for one leg: the slower of the road service's estimate (when the road has
 * loaded) and the app's usual rule of thumb, about 28 km/h in the hills and 40 km/h elsewhere.
 * Routing services assume open roads, which Indian traffic and hill roads rarely are.
 */
export function driveMinutes(km: number, roadMinutes: number | null, hilly: boolean): number {
  const rule = (km / (hilly ? 28 : 40)) * 60;
  return Math.max(5, Math.ceil(Math.max(rule, roadMinutes ?? 0) / 5) * 5);
}

/**
 * Sunrise and sunset in India time (minutes after midnight) for a date ("2027-01-15") and place, from
 * NOAA's solar equations. Good to a couple of minutes; hills and valleys can bring dusk earlier.
 */
export function sunTimes(date: string, lat: number, lng: number): { sunrise: number; sunset: number } | null {
  const noon = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(noon.getTime())) return null;
  const dayOfYear = Math.round((noon.getTime() - Date.UTC(noon.getUTCFullYear(), 0, 1)) / 86_400_000) + 1;
  const g = ((2 * Math.PI) / 365) * (dayOfYear - 1);
  const eqTime =
    229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g);
  const rad = (d: number) => (d * Math.PI) / 180;
  const cosHa = Math.cos(rad(90.833)) / (Math.cos(rad(lat)) * Math.cos(decl)) - Math.tan(rad(lat)) * Math.tan(decl);
  if (cosHa < -1 || cosHa > 1) return null;
  const ha = (Math.acos(cosHa) * 180) / Math.PI;
  const IST = 330;
  return {
    sunrise: Math.round(720 - 4 * (lng + ha) - eqTime + IST),
    sunset: Math.round(720 - 4 * (lng - ha) - eqTime + IST),
  };
}

/** The date of day `day` (1-based) of a trip starting on `start`, as "2027-01-15". */
export function dayDate(start: string | null, day: number): string | null {
  if (!start) return null;
  const d = new Date(`${start}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + day - 1);
  return d.toISOString().slice(0, 10);
}

/** "9:05 AM". Times after midnight wrap round. */
export function clockText(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** "9:00–10:30 AM", or "11:30 AM–1:00 PM" when it crosses noon. */
export function timeRange(from: number, to: number): string {
  const [a, b] = [clockText(from), clockText(to)];
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)}–${b}` : `${a}–${b}`;
}

/** "40 min", "1 h", "2 h 15 min". */
export function durationText(min: number): string {
  const m = Math.round(min / 5) * 5;
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
}

export type TimelineStop = { name: string; type: string };
/** One leg of the day's drive, in order: from where the day starts (if it starts somewhere else) to each place. */
export type TimelineLeg = { km: number; minutes: number | null };

export type Gap =
  | { kind: "drive"; start: number; end: number; km: number; lunchOnWay: boolean }
  | { kind: "lunch"; start: number; end: number };
export type Visit = { arrive: number; leave: number; dark: "after" | "during" | null; lunch: boolean };

export type DayTimeline = {
  start: number;
  end: number;
  /** What happens before each place: the drive there, and lunch if it falls then. */
  before: Gap[][];
  visits: Visit[];
  sunset: number | null;
  driveMinutes: number;
  warnings: string[];
};

/**
 * Lays a day out on the clock. `legs` has one leg per place when the day starts somewhere else (the
 * day before's last place) and one fewer when it starts at its first place. `sunset` comes from
 * sunTimes for the trip date, or null without dates.
 */
export function dayTimeline({
  startAt,
  stops,
  legs,
  startsElsewhere,
  sunset,
  hilly,
}: {
  startAt: number;
  stops: TimelineStop[];
  legs: TimelineLeg[];
  startsElsewhere: boolean;
  sunset: number | null;
  hilly: boolean;
}): DayTimeline | null {
  if (!stops.length) return null;
  let t = startAt;
  let hadLunch = false;
  let driving = 0;
  let darkDriving = 0;
  const before: Gap[][] = stops.map(() => []);
  const visits: Visit[] = [];

  const lunchNow = (i: number) => {
    if (hadLunch || t < LUNCH_FROM || t > LUNCH_UNTIL) return;
    before[i].push({ kind: "lunch", start: t, end: t + LUNCH_MINUTES });
    t += LUNCH_MINUTES;
    hadLunch = true;
  };

  stops.forEach((stop, i) => {
    const leg = startsElsewhere ? legs[i] : i > 0 ? legs[i - 1] : undefined;
    if (leg) {
      lunchNow(i);
      const d = driveMinutes(leg.km, leg.minutes, hilly);
      // A long drive through lunchtime stops for lunch on the way.
      const lunchOnWay = !hadLunch && d >= 90 && t < LUNCH_FROM && t + d > LUNCH_FROM + 60;
      const end = t + d + (lunchOnWay ? LUNCH_MINUTES : 0);
      before[i].push({ kind: "drive", start: t, end, km: leg.km, lunchOnWay });
      if (sunset !== null) darkDriving += Math.max(0, end - Math.max(t, sunset));
      driving += d;
      hadLunch ||= lunchOnWay;
      t = end;
    }
    const lunchThere = !hadLunch && FOOD_PLACES.has(stop.type) && t >= LUNCH_THERE_FROM && t <= LUNCH_UNTIL;
    if (lunchThere) hadLunch = true;
    else lunchNow(i);
    const leave = t + visitMinutes(stop.type) + (lunchThere ? LUNCH_THERE_MINUTES : 0);
    const outdoors = OUTDOORS.has(stop.type) && sunset !== null;
    visits.push({
      arrive: t,
      leave,
      dark: outdoors && t >= sunset - 15 ? "after" : outdoors && leave > sunset + 15 ? "during" : null,
      lunch: lunchThere,
    });
    t = leave;
  });

  const warnings: string[] = [];
  if (darkDriving >= 30) {
    warnings.push(`About ${durationText(darkDriving)} of driving after dark${hilly ? " on hill roads" : ""}`);
  }
  if (t > LATE) warnings.push(`A long day: you'd finish around ${clockText(t)}`);
  return { start: startAt, end: t, before, visits, sunset, driveMinutes: driving, warnings };
}
