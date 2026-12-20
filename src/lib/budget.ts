// Per-person trip budget in INR, as the design doc describes:
//   travel (there and back, and between places) + stay x nights / people per room + food x days + entry fees.
// Shared costs are worked out for the whole group, then split evenly: the rooms it needs, the cars it
// rents, the cabs or tempo travellers it hires. Every part is a range (low to high) because group
// trips vary a lot. The rates are rough starting figures from general knowledge, not live prices.

import { inr } from "./format";
import { roadKm, straightKm } from "./geo";
import type { BudgetPartKey, BudgetTier, OwnCost, OwnCosts, TravelMode } from "./types";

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
/** Bigger groups get around in tempo travellers: 12 seats, at about this many times a cab's rate per km. */
const TEMPO_SEATS = 12;
const TEMPO_RATE = 1.6;
/** Self-drive cars, smallest first. Seven- and eight-seaters (Ertiga or Innova size) cost about the same. */
const CARS: { label: string; seats: number; rentPerDay: Range; fuelPerKm: Range }[] = [
  { label: "car", seats: 5, rentPerDay: [2500, 4500], fuelPerKm: [7, 10] },
  { label: "seven-seater car", seats: 7, rentPerDay: [3500, 6500], fuelPerKm: [9, 13] },
  { label: "eight-seater car", seats: 8, rentPerDay: [3500, 6500], fuelPerKm: [9, 13] },
];
const MOST_SEATS = Math.max(...CARS.map((c) => c.seats));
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

export type BudgetPart = { key: BudgetPartKey; label: string; range: Range; note: string };
/** A line as it counts: the group's own amount when they typed one. `site` is always the app's estimate. */
export type PricedPart = BudgetPart & { site: Range; own: OwnCost | null };

const mul = (r: Range, k: number): Range => [r[0] * k, r[1] * k];
const add = (...rs: Range[]): Range => rs.reduce<Range>((s, r) => [s[0] + r[0], s[1] + r[1]], [0, 0]);
const atLeast = (r: Range, min: Range): Range => [Math.max(r[0], min[0]), Math.max(r[1], min[1])];

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const splitText = (people: number) => (people > 1 ? `, split ${people} ways` : "");

/** The self-drive cars the group needs: as few as fit everyone, each the smallest size that will do. */
export function carsFor(people: number) {
  const count = Math.ceil(people / MOST_SEATS);
  const each = Math.ceil(people / count);
  return { ...CARS.find((c) => c.seats >= each)!, count };
}

/** What the group hires to get around the destination: one cab for up to six, tempo travellers beyond. */
export function localRide(tier: BudgetTier, people: number): { label: string; count: number; perKm: Range } {
  if (people <= CAB_SEATS) return { label: "cab", count: 1, perKm: TIERS[tier].cabPerKm };
  return { label: "tempo traveller", count: Math.ceil(people / TEMPO_SEATS), perKm: mul(TIERS[tier].cabPerKm, TEMPO_RATE) };
}

/** Rooms the group needs: everyone sharing as agreed, the last room taking whoever is left. */
export const roomsFor = (people: number, sharing: number) => Math.ceil(people / Math.max(1, sharing));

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
      const cars = carsFor(people);
      const perCar = add(mul(cars.rentPerDay, days), mul(cars.fuelPerKm, road * 2), mul(TOLL_PER_KM, road * 2));
      return mul(perCar, cars.count / people);
    }
  }
}

/** What one extra km driven around the destination costs each person. */
function localPerKm(input: Pick<BudgetInput, "tier" | "travelMode" | "people">): Range {
  const people = Math.max(1, input.people);
  if (input.travelMode === "car") {
    const cars = carsFor(people);
    return mul(cars.fuelPerKm, cars.count / people);
  }
  const ride = localRide(input.tier, people);
  return mul(ride.perKm, ride.count / people);
}

/** What going to one place and back adds per person: the drive plus its entry fee. */
export function placeCost(input: Pick<BudgetInput, "tier" | "travelMode" | "people">, main: Point, place: Point & { avg_entry_inr: number }): Range {
  const km = roadKm(main, place) * 2;
  return add(mul(localPerKm(input), km), [place.avg_entry_inr, place.avg_entry_inr]);
}

/** What the travel line covers: the trip there and back, then the driving between places. */
function travelNote({ tier, travelMode, start, main, localKm }: BudgetInput, people: number): string {
  const cars = carsFor(people);
  const ride = localRide(tier, people);
  const ownCar = travelMode === "car";

  const there =
    travelMode && start
      ? `${TRAVEL[travelMode]}, return, about ${roadKm(start, main)} km each way${ownCar ? `, ${plural(cars.count, cars.label)} (rent, fuel and tolls)` : ""}`
      : null;
  const hired = ride.count === 1 ? `${people > 1 ? "shared " : ""}${ride.label}` : plural(ride.count, ride.label);
  const drivenIn = ownCar ? `your ${cars.count === 1 ? cars.label : plural(cars.count, cars.label)} (fuel)` : hired;
  const around = localKm ? `${localKm} km between places${there && ownCar ? "" : ` by ${drivenIn}`}` : null;

  // A ticket is each person's own, so only a car or a hired ride is split.
  const split = ownCar || around ? splitText(people) : "";
  if (there) return `${there}${around ? `, plus about ${around}` : ""}${split}`;
  const missing = `The trip there isn't counted yet: ${travelMode ? "add your starting city" : "pick how you're travelling"}`;
  return around ? `About ${around}${split}. ${missing}` : missing;
}

export function estimate(input: BudgetInput): { total: Range; parts: BudgetPart[] } {
  const tier = TIERS[input.tier];
  const people = Math.max(1, input.people);
  const nights = Math.max(0, input.days - 1);
  const sharing = Math.max(1, Math.min(input.roomSharing, people));
  const rooms = roomsFor(people, sharing);
  const there: Range =
    input.travelMode && input.start ? travelCost(input.travelMode, input.start, input.main, people, input.days) : [0, 0];
  const around = mul(localPerKm({ ...input, people }), input.localKm);

  const parts: BudgetPart[] = [
    { key: "travel", label: "Travel", range: add(there, around), note: travelNote(input, people) },
    {
      key: "stay",
      label: "Stay",
      range: mul(tier.room, (nights * rooms) / people),
      note: `${plural(nights, "night")}, ${people === 1 ? "1 room" : `${plural(rooms, "room")} (${sharing} per room)`}, ${tier.label.toLowerCase()}`,
    },
    { key: "food", label: "Food", range: mul(tier.food, input.days), note: `${input.days} ${input.days === 1 ? "day" : "days"}` },
    {
      key: "entry",
      label: "Entry fees",
      range: [input.entryFees, input.entryFees],
      note: input.entryFees ? "From each planned place's usual fee" : "None known for these places",
    },
  ];
  return { total: add(...parts.map((p) => p.range)), parts };
}

/** Swaps in the group's own amounts, as each person's share, and adds everything up again. */
export function withOwnCosts(parts: BudgetPart[], own: OwnCosts, people: number): { total: Range; parts: PricedPart[] } {
  const priced = parts.map((p): PricedPart => {
    const mine = own[p.key] ?? null;
    if (!mine) return { ...p, site: p.range, own: null };
    const each = mine.per === "group" ? mine.amount / Math.max(1, people) : mine.amount;
    return { ...p, site: p.range, range: [each, each], own: mine };
  });
  return { total: add(...priced.map((p) => p.range)), parts: priced };
}

/** Rounds for display so the figures don't look more exact than they are: ₹10s under ₹1,000, else ₹100s. */
export function roundRupees(n: number): number {
  const step = Math.abs(n) < 1000 ? 10 : 100;
  return Math.round(n / step) * step;
}

/** "₹4,100 to ₹6,800" in round figures, or one exact amount when there's no range (an amount someone typed). */
export function money(r: Range): string {
  if (r[0] === r[1]) return inr(r[0]);
  const [low, high] = r.map(roundRupees);
  return low === high ? inr(low) : `${inr(low)} to ${inr(high)}`;
}
