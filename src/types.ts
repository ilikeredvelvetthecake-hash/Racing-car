// Where the race is right now.
// idle -> waiting -> red -> yellow -> green -> finished
export type RaceState = "idle" | "waiting" | "red" | "yellow" | "green" | "finished";

// ONE car's data for the current lap.
export type Car = {
  carId: number;
  name: string;
  lapTimeS: number | null; // null = lap not finished yet
  speedKmh: number | null; // null = not measured yet
  foul: boolean; // true when the car started early
};

// Everything the page needs to draw itself.
export type Race = {
  state: RaceState;
  cars: Car[];
  foulUnknown: boolean; // true when the hardware said "foul" without naming the car
};

// The messages the backend sends through the WebSocket.
export type RaceEvent =
  | { type: "status"; state: "idle" | "waiting" }
  | { type: "light"; state: "red" | "yellow" | "green" }
  | { type: "foul"; car_id: number | null }
  | { type: "result"; car_id: number; lap_time_s: number; speed_kmh: number | null };