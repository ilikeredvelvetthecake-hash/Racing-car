// Use this ONLY if you keep the original backend (main.py) unchanged.
// The original backend forwards each ESP32 line as {"text": "...", "status": ...}.
// This file turns that text into a RaceEvent, doing in the browser what
// serial_parser.py does in my version of the backend.
import type { RaceEvent } from "./types";

export function parseLine(raw: string): RaceEvent | null {
  const text = raw.trim().toUpperCase();

  // RESULT,1,12.84,4.8  -> car 1, lap 12.84 s, speed 4.8 km/h
  if (text.startsWith("RESULT,")) {
    const [, car, lap, speed] = text.split(",");
    const carId = Number(car);
    const lapTimeS = Number(lap);
    const speedKmh = Number(speed);
    if ([carId, lapTimeS, speedKmh].some(Number.isNaN)) return null;
    return { type: "result", car_id: carId, lap_time_s: lapTimeS, speed_kmh: speedKmh };
  }

  // FOUL,2  -> car 2 started early
  if (text.startsWith("FOUL,")) {
    const carId = Number(text.split(",")[1]);
    return Number.isNaN(carId) ? null : { type: "foul", car_id: carId };
  }

  const raceTime = text.match(/RACE TIME:\s*(\d+(?:\.\d+)?)\s*SECONDS?\b/);
  if (raceTime) {
    const lapTimeS = Number(raceTime[1]);
    if (Number.isFinite(lapTimeS)) {
      return { type: "result", car_id: 1, lap_time_s: lapTimeS, speed_kmh: null };
    }
  }

  // "XUAT PHAT" also appears in the valid green-light message, so only match
  // the explicit false-start messages printed by the ESP32.
  if (
    text.includes("FALSE START") ||
    text.includes("XUAT PHAT KHI DEN DO/VANG") ||
    text.includes("PHAM QUY") ||
    text.includes("XUAT PHAT SOM")
  ) {
    return { type: "foul", car_id: null }; // this line does not say which car
  }
  if (text.includes("NEW RACE STARTED")) return { type: "status", state: "waiting" };
  if (text.includes("DEN DO") || text.includes("RED LIGHT")) return { type: "light", state: "red" };
  if (text.includes("DEN VANG") || text.includes("YELLOW LIGHT")) return { type: "light", state: "yellow" };
  if (text.includes("DEN XANH") || text.includes("GREEN LIGHT")) return { type: "light", state: "green" };

  return null; // titles, "=====", debug text: not interesting
}

