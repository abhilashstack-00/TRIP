// Links that open Instagram and YouTube on a place, so the group can see what people post about it.

import { straightKm } from "./geo";
import { isStay } from "./placekinds";

type Point = { lat: number; lng: number };
type Spot = Point & { name: string; type: string; state?: string | null };
type Main = Point & { name: string; state: string | null };

/** Within this many km of the main destination, its name says best where a place is. */
const NEAR_KM = 15;

/** What to search for: the place's name, plus the trip's town when it's close by or else the state. */
export function searchWords(spot: Spot, main: Main): string {
  const where = straightKm(main, spot) <= NEAR_KM ? main.name : (spot.state ?? main.state ?? "India");
  return spot.name.toLowerCase().includes(where.toLowerCase()) ? spot.name : `${spot.name} ${where}`;
}

export function postLinks(spot: Spot, main: Main): { label: string; href: string }[] {
  const words = encodeURIComponent(searchWords(spot, main));
  // A sight has a hashtag of its own. A hotel, cafe or restaurant often shares its name with something
  // else (#khyber is a district in Pakistan), so search for those with the town's name.
  const business = isStay(spot.type) || spot.type === "Cafe" || spot.type === "Restaurant";
  const tag = business ? "" : spot.name.split(",")[0].toLowerCase().replace(/[^a-z0-9]/g, "");
  return [
    {
      label: "Instagram",
      href: tag ? `https://www.instagram.com/explore/tags/${tag}/` : `https://www.instagram.com/explore/search/keyword/?q=${words}`,
    },
    { label: "YouTube", href: `https://www.youtube.com/results?search_query=${words}` },
  ];
}
