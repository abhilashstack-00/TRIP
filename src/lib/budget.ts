// Per-person trip budget in INR, as the design doc describes:
//   travel + stay x nights / people per room + food x days + getting around + entry fees.
// Every part is a range (low to high) because group trips vary a lot. The rates are rough starting
// figures from general knowledge, not live prices.

import { roadKm, straightKm } from "./geo";
import type { BudgetTier, TravelMode } from "./types";

export type Range = [number, number];

export const TIERS: Record<BudgetTier, { label: string; room: Range; food: Range; cabPerKm: Range }> = {
  backpacker: { label: "Backpacker", room: [800, 1500], food: [400, 600], cabPerKm: [12, 15] },
  mid: { label: "Mid-range", room: [2000, 4000], food: [700, 1200], cabPerKm: [15, 20] },
  comfort: { label: "Comfort", room: [5000, 9000], food: [1500, 2500], cabPerKm: [20, 25] },
};

export const TRAVEL: Record<TravelMode, string> = {
  train_sleeper: "Train, sleeper",
  train_3ac: "Train, 3AC",
  bus: "AC sleeper bus",
  flight: "Flight",
  car: "Self-drive car",
};

const CAB_SEATS = 6;
const CAR_SEATS = 5;
const CAR_RENT_PER_DAY: Range = [2500, 4500];
const FUEL_PER_KM: Range = [7, 10];
const TOLL_PER_KM: Range = [1, 1.5];

type Point = { lat: number; lng: number };

export type BudgetInput = {
  tier: BudgetTier;
  travelMode: TravelMode | null;
  /** Where the group sets off from, once it is found on the map. */
  start: Point | null;
  main: Point;
  people: number;
  roomSharing: number;
  days: number;
  /** Road km driven around the destination over the whole trip. */
  localKm: number;
  entryFees: number;
};

export type BudgetPart = { key: string; label: string; range: Range; note: string };

const mul = (r: Range, k: number): Range => [r[0] * k, r[1] * k];
const add = (...rs: Range[]): Range => rs.reduce<Range>((s, r) => [s[0] + r[0], s[1] + r[1]], [0, 0]);
const atLeast = (r: Range, min: Range): Range => [Math.max(r[0], min[0]), Math.max(r[1], min[1])];

/** Return travel per person from the starting city, or null when it can't be worked out yet. */
export function travelCost(mode: TravelMode, start: Point, main: Point, people: number, days: number): Range {
  const road = roadKm(start, main);
  switch (mode) {
    case "train_sleeper":
      return mul(atLeast(mul([0.45, 0.65], road), [200, 300]), 2);
    case "train_3ac":
      return mul(atLeast(mul([1.15, 1.6], road), [500, 700]), 2);
    case "bus":
      return mul(atLeast(mul([1.6, 2.8], road), [300, 500]), 2);
    case "flight": {
      const air = straightKm(start, main);
      return mul(add([2500, 4500], mul([3, 5], air)), 2);
    }
    case "car": {
      const cars = Math.ceil(people / CAR_SEATS);
      const perCar = add(mul(CAR_RENT_PER_DAY, days), mul(FUEL_PER_KM, road * 2), mul(TOLL_PER_KM, road * 2));
      return mul(perCar, cars / people);
    }
  }
}

/** What one extra km driven around the destination costs each person. */
function localPerKm(input: Pick<BudgetInput, "tier" | "travelMode" | "people">): Range {
  if (input.travelMode === "car") return mul(FUEL_PER_KM, Math.ceil(input.people / CAR_SEATS) / input.people);
  return mul(TIERS[input.tier].cabPerKm, Math.ceil(input.people / CAB_SEATS) / input.people);
}

/** What going to one place and back adds per person: the drive plus its entry fee. */
export function placeCost(input: Pick<BudgetInput, "tier" | "travelMode" | "people">, main: Point, place: Point & { avg_entry_inr: number }): Range {
  const km = roadKm(main, place) * 2;
  return add(mul(localPerKm(input), km), [place.avg_entry_inr, place.avg_entry_inr]);
}

export function estimate(input: BudgetInput): { total: Range; parts: BudgetPart[] } {
  const tier = TIERS[input.tier];
  const people = Math.max(1, input.people);
  const nights = Math.max(0, input.days - 1);
  const sharing = Math.max(1, Math.min(input.roomSharing, people));

  const travel: BudgetPart = !input.travelMode
    ? { key: "travel", label: "Getting there", range: [0, 0], note: "Not counted yet: pick how you're getting there" }
    : !input.start
      ? { key: "travel", label: "Getting there", range: [0, 0], note: "Not counted yet: add your starting city" }
      : {
          key: "travel",
          label: "Getting there",
          range: travelCost(input.travelMode, input.start, input.main, people, input.days),
          note: `${TRAVEL[input.travelMode]}, return, about ${roadKm(input.start, input.main)} km each way${input.travelMode === "car" ? `, rent and fuel split ${Math.min(people, CAR_SEATS)} ways` : ""}`,
        };

  const parts: BudgetPart[] = [
    travel,
    {
      key: "stay",
      label: "Stay",
      range: mul(tier.room, nights / sharing),
      note: `${nights} ${nights === 1 ? "night" : "nights"}, ${sharing} per room, ${tier.label.toLowerCase()}`,
    },
    { key: "food", label: "Food", range: mul(tier.food, input.days), note: `${input.days} ${input.days === 1 ? "day" : "days"}` },
    {
      key: "local",
      label: "Getting around",
      range: mul(localPerKm({ ...input, people }), input.localKm),
      note: input.localKm
        ? `About ${input.localKm} km between places by ${input.travelMode === "car" ? "your car (fuel)" : "shared cab"}`
        : "No driving planned yet",
    },
    {
      key: "entry",
      label: "Entry fees",
      range: [input.entryFees, input.entryFees],
      note: input.entryFees ? "From each planned place's usual fee" : "None known for these places",
    },
  ];
  return { total: add(...parts.map((p) => p.range)), parts };
}

/** Rounds for display so the figures don't look more exact than they are: ₹10s under ₹1,000, else ₹100s. */
export function roundRupees(n: number): number {
  const step = Math.abs(n) < 1000 ? 10 : 100;
  return Math.round(n / step) * step;
}
