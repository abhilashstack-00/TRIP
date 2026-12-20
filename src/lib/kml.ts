// The trip as a KML file, which Google My Maps imports: a pin for every place and a line for every road.
// My Maps then shows up in the Google Maps app. Google has no free way to put pins there straight from a website.

import { tripDayDate } from "./format";
import { straightKm } from "./geo";
import { isStay } from "./placekinds";
import { clockText, timeRange, type DayTimeline } from "./timeline";
import type { TripPlace } from "./types";

type Pin = { tp: TripPlace; n: number };
/** A drive between two places. `road` is false while its shape is only a straight-line guess. */
export type Leg = { path: [number, number][]; km: number; road: boolean };
type Day = { day: number; colour: string; from: Pin | null; stops: Pin[]; legs: Leg[]; timeline: DayTimeline | null };

const NO_DAY = "#6b6475";

const text = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** KML writes colours as alpha, blue, green, red. */
const colourOf = (hex: string) => `ff${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`;
const point = (lat: number, lng: number) => `${lng.toFixed(6)},${lat.toFixed(6)}`;

/** A road's shape with a point about every 50 m, since My Maps only takes so many points in one map. */
function thin(path: Leg["path"]): Leg["path"] {
  let last = path[0];
  return path.filter((p, i) => {
    const keep = i === 0 || i === path.length - 1 || straightKm({ lat: last[0], lng: last[1] }, { lat: p[0], lng: p[1] }) >= 0.05;
    if (keep) last = p;
    return keep;
  });
}

const style = (id: string, hex: string) =>
  `<Style id="${id}"><IconStyle><color>${colourOf(hex)}</color><Icon><href>https://www.gstatic.com/mapspro/images/stock/503-wht-blank_maps.png</href></Icon></IconStyle>` +
  `<LineStyle><color>${colourOf(hex)}</color><width>4</width></LineStyle></Style>`;

const pin = ({ tp, n }: Pin, styleId: string, about: string[]) =>
  `<Placemark><name>${text(`${n}. ${tp.place.name}`)}</name><description>${text([...about, tp.place.type].join(", "))}</description>` +
  `<styleUrl>#${styleId}</styleUrl><Point><coordinates>${point(tp.place.lat, tp.place.lng)}</coordinates></Point></Placemark>`;

export function tripKml(name: string, startDate: string | null, days: Day[], unplanned: Pin[]): string {
  const places = days.flatMap(({ day, from, stops, legs, timeline }) => {
    const id = `day${day}`;
    const when = `Day ${day}${startDate ? ` (${tripDayDate(startDate, day)})` : ""}`;
    const pins = stops.map((s, i) => {
      const visit = timeline?.visits[i];
      const time = !visit
        ? []
        : [isStay(s.tp.place.type) ? `check in about ${clockText(visit.arrive)}` : timeRange(visit.arrive, visit.leave)];
      return pin(s, id, [when, ...time]);
    });
    const chain = from ? [from, ...stops] : stops;
    const roads = legs.flatMap((leg, i) =>
      leg.road
        ? `<Placemark><name>${text(`${chain[i].tp.place.name} to ${chain[i + 1].tp.place.name}`)}</name>` +
          `<description>${text(`${when}, about ${Math.round(leg.km)} km`)}</description><styleUrl>#${id}</styleUrl>` +
          `<LineString><tessellate>1</tessellate><coordinates>${thin(leg.path).map(([lat, lng]) => point(lat, lng)).join(" ")}</coordinates></LineString></Placemark>`
        : [],
    );
    return [...pins, ...roads];
  });
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${text(name)}</name>`,
    ...days.map(({ day, colour }) => style(`day${day}`, colour)),
    style("noday", NO_DAY),
    ...places,
    ...unplanned.map((p) => pin(p, "noday", ["Not on a day yet"])),
    `</Document></kml>`,
  ].join("\n");
}
