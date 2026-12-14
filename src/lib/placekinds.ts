// What the Explore tab can look for, and which place types are somewhere to sleep. Shared by the
// server (the nearby search) and the browser (Explore, the day plan and its clock times).

export type ExploreKind = "sights" | "stays" | "cafes" | "food";

export const EXPLORE_KINDS: { id: ExploreKind; label: string; one: string }[] = [
  { id: "sights", label: "Sights", one: "Sight" },
  { id: "stays", label: "Stays", one: "Stay" },
  { id: "cafes", label: "Cafes", one: "Cafe" },
  { id: "food", label: "Restaurants", one: "Restaurant" },
];

/** How far Explore looks, in km. Sights are worth a drive; somewhere to sleep or eat should be close. */
export const SIGHT_RADII = [20, 40, 70, 100] as const;
export const NEARBY_RADII = [2, 5, 10, 20] as const;

/** Somewhere the group sleeps. A stay ends its day in the plan, and the next day starts from it. */
const STAY_TYPES = new Set([
  "Stay",
  "Hotel",
  "Guest house",
  "Homestay",
  "Hostel",
  "Resort",
  "Motel",
  "Cottage",
  "Apartment",
  "Camp",
]);

export const isStay = (type: string) => STAY_TYPES.has(type);
