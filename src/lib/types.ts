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
  main: Place;
};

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

export type PlaceSource = "name" | "reel" | "text" | "gem";

export type TripPlace = {
  id: string;
  trip_id: string;
  place_id: string;
  added_by: string;
  source: PlaceSource;
  source_url: string | null;
  note: string | null;
  day_no: number | null;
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

/** A place found by the India-wide search, not yet saved to our place list. */
export type FoundPlace = {
  osm_id: string;
  name: string;
  label: string;
  type: string;
  state: string | null;
  district: string | null;
  lat: number;
  lng: number;
};
