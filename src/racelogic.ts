// The rules of the page: how each message from the backend changes the race.
// These are plain functions (no React), so they are easy to read and test.
import type { Car, Race, RaceEvent } from "./types";

// One name per car the hardware reports. Your hardware races ONE car at a time.
const CAR_NAMES = ["Car 1"];

function freshCars(): Car[] {
  return CAR_NAMES.map((name, i) => ({
    carId: i + 1,
    name,
    lapTimeS: null,
    speedKmh: null,
    foul: false,
  }));
}

export function initialRace(): Race {
  return { state: "idle", cars: freshCars(), foulUnknown: false };
}

// The lap is over when every car has either a lap time or a foul.
function checkFinished(race: Race): Race {
  const allDone = race.cars.every((c) => c.lapTimeS !== null || c.foul);
  return allDone ? { ...race, state: "finished" } : race;
}

export function applyEvent(race: Race, event: RaceEvent): Race {
  switch (event.type) {
    case "status": {
      const hasFoul = race.foulUnknown || race.cars.some((car) => car.foul);
      if (event.state === "waiting" && hasFoul) return { ...race, state: event.state };
      return { state: event.state, cars: freshCars(), foulUnknown: false };
    }

    case "light": // red / yellow / green
      return { ...race, state: event.state };

    case "foul": {
      const carExists = race.cars.some((c) => c.carId === event.car_id);
      if (event.car_id === null || !carExists) {
        return { ...race, state: "finished", foulUnknown: true };
      }
      const cars = race.cars.map((c) => (c.carId === event.car_id ? { ...c, foul: true } : c));
      return checkFinished({ ...race, cars });
    }

    case "result": {
      const cars = race.cars.map((c) =>
        c.carId === event.car_id
          ? { ...c, lapTimeS: event.lap_time_s, speedKmh: event.speed_kmh }
          : c,
      );
      return checkFinished({ ...race, cars });
    }
  }
}