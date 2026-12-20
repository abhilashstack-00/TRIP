export type Place = {
  id: string;
  name: string;
  type: string;
  state: string | null;
  district: string | null;
  lat: number;
  lng: number;
  hype_score: number | null;
  crowd_level: "Quiet" | "Medium" | "Busy" | null;
  avg_entry_inr: number;
  wikidata_id: string | null;
};

/** A well-known place near a point, suggested as a sight in Explore. */
export type Gem = {
  /** Wikidata id, for example Q1194566. */
  id: string;
  name: string;
  type: string;
  lat: number;
  lng: number;
  /** 1 to 100: how much people look this place up online. */
  buzz: number;
  /** English Wikipedia reads over the last 60 days, when it has an article. */
  reads60d: number | null;
  wikiUrl: string | null;
};

/** A well-known place near a trip, offered as a suggestion while typing. */
export type NearbyName = Pick<Gem, "id" | "name" | "type" | "lat" | "lng"> & {
  /** How many language editions of Wikipedia cover it; ranks the suggestions. */
  sitelinks: number;
  /** Other spellings people type, such as Murudeshwara for Murdeshwar. */
  aliases: string[];
};

/** A hotel, cafe or restaurant near a point, from OpenStreetMap, offered in Explore. */
export type NearbySpot = {
  /** OpenStreetMap id such as "node/123". */
  id: string;
  name: string;
  /** Hotel, Guest house, Homestay, Hostel, Resort, Cafe, Restaurant and so on. */
  type: string;
  lat: number;
  lng: number;
  /** The village, neighbourhood or town it's in. */
  locality: string | null;
  district: string | null;
  state: string | null;
  /** Up to three cuisines, such as "Indian, Chinese, Italian". */
  cuisine: string | null;
  veg: "only" | "options" | null;
  stars: number | null;
  website: string | null;
  phone: string | null;
};

/** A YouTube video about a place, with YouTube's own numbers (null when the channel hides them). */
export type TalkVideo = {
  id: string;
  title: string;
  channel: string;
  publishedAt: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
};

export type Trip = {
  id: string;
  name: string;
  main_place_id: string;
  start_date: string | null;
  end_date: string | null;
  budget_cap_inr: number | null;
  start_city: string | null;
  status: "planning" | "locked" | "done";
  invite_code: string;
  created_by: string;
  budget_tier: BudgetTier;
  travel_mode: TravelMode | null;
  /** People sharing a room, 1 to 4. */
  room_sharing: number;
  /** People going, for splitting the budget; null counts everyone in the trip room. */
  group_size: number | null;
  /** The group's own amounts for lines of the budget, used instead of the app's estimate. */
  own_costs: OwnCosts;
  /** When each day of the plan starts, in minutes after midnight (480 = 8:00 AM). */
  day_start: number;
  main: Place;
};

export type BudgetPartKey = "travel" | "stay" | "food" | "local" | "entry";
/** An amount the group typed, in rupees: each person's share, or a total that's split between everyone. */
export type OwnCost = { amount: number; per: "person" | "group" };
export type OwnCosts = Partial<Record<BudgetPartKey, OwnCost>>;

export type BudgetTier = "backpacker" | "mid" | "comfort";
export type TravelMode = "train_sleeper" | "train_3ac" | "bus" | "flight" | "car";

export type Member = {
  trip_id: string;
  user_id: string;
  role: "admin" | "member";
  joined_at: string;
};

export type Profile = {
  id: string;
  name: string | null;
};

export type PlaceSource = "name" | "map" | "reel" | "text" | "gem";

export type TripPlace = {
  id: string;
  trip_id: string;
  place_id: string;
  added_by: string;
  source: PlaceSource;
  source_url: string | null;
  note: string | null;
  day_no: number | null;
  /** Position on its day when someone has set the order; null while the day is in auto order. */
  stop_no: number | null;
  status: "suggested" | "shortlisted" | "dropped";
  created_at: string;
  place: Place;
};

export type VoteValue = "up" | "maybe" | "skip";

export type Vote = {
  trip_place_id: string;
  user_id: string;
  trip_id: string;
  value: VoteValue;
};

export type Message = {
  id: string;
  trip_id: string;
  user_id: string;
  body: string;
  trip_place_id: string | null;
  created_at: string;
};

/** A place found by the India-wide search or a map tap, not yet saved to our place list. */
export type FoundPlace = {
  /** OpenStreetMap id such as "node/123"; null for a bare spot tapped on the map. */
  osm_id: string | null;
  name: string;
  label: string;
  type: string;
  state: string | null;
  district: string | null;
  lat: number;
  lng: number;
};
