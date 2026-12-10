import type { Car, RaceState } from "../types";
import { useRace } from "../useRace.ts";

// A small colored square for each car, so you can tell them apart.
const SWATCH: Record<number, string> = {
  1: "bg-[#FF4D5E]",
  2: "bg-[#3FA9FF]",
};

// The three start lights. "on" is the color when that light is lit.
const LIGHTS = [
  { key: "red", on: "bg-[#FF4D5E]" },
  { key: "yellow", on: "bg-[#FFD23F]" },
  { key: "green", on: "bg-[#38D96B]" },
] as const;

// The message shown for each race state.
const MESSAGES: Record<RaceState, string> = {
  idle: "READY",
  waiting: "WAITING FOR HARDWARE...",
  red: "GET READY...",
  yellow: "GET READY...",
  green: "GO!",
  finished: "LAP FINISHED",
};

// Lower lap time = better rank. Cars with a foul or no lap yet go to the bottom.
function score(car: Car) {
  return car.foul || car.lapTimeS === null ? 9999 : car.lapTimeS;
}

export default function Leaderboard() {
  // race = the data, connected = is the backend reachable, send = send a command
  const { race, connected, send } = useRace();
  const { state, cars } = race;

  // Work out what to show.
  const ranked = [...cars].sort((a, b) => score(a) - score(b));
  const foulCars = cars.filter((c) => c.foul);
  const showFoul = foulCars.length > 0 || race.foulUnknown;
  // Don't send another START while waiting for the board or while a race is active.
  const raceRunning =
    state === "waiting" || state === "red" || state === "yellow" || state === "green";
  const canStart = connected && !raceRunning;

  let statusText = "Live";
  let statusDot = "bg-[#38D96B]"; // green
  if (!connected) {
    statusText = "Disconnected";
    statusDot = "bg-[#FF4D5E]"; // red
  } else if (showFoul) {
    statusText = "Foul";
    statusDot = "bg-[#FF4D5E]";
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#2B2E36] p-4 text-white">
      {/* Title */}
      <h1 className="border-b-4 border-[#8F1A26] bg-[#D62839] px-8 py-4 text-center text-lg">
        LEADERBOARD
      </h1>
      <p className="text-2xl text-[#FFD23F]">★★★</p>

      {/* Start lights + message + START button */}
      <section className="flex flex-col items-center gap-3">
        <div className="flex gap-3">
          {LIGHTS.map((light) => (
            <i
              key={light.key}
              className={"h-6 w-6 " + (state === light.key ? light.on : "bg-[#0A0A12]")}
            />
          ))}
        </div>
        <p className="text-xs text-[#FFD23F]">{MESSAGES[state]}</p>

        <button
          onClick={() => send("start")}
          disabled={!canStart}
          className="border-4 border-[#FFD23F] bg-[#D62839] px-8 py-3 text-sm shadow-[4px_4px_0_#8F1A26] enabled:cursor-pointer enabled:hover:bg-[#EF5A69] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {state === "finished" ? "RACE AGAIN" : "START"}
        </button>
      </section>

      {/* Foul alert: only appears when a car started early */}
      {showFoul && (
        <div className="w-full max-w-xl border-4 border-[#FFD23F] bg-[#D62839] p-4 text-center">
          <p className="text-base">FOUL DETECTED!</p>
          <p className="mt-2 text-xs text-[#FFD23F]">
            {foulCars.length > 0
              ? foulCars.map((c) => c.name.toUpperCase()).join(" AND ") + " STARTED EARLY"
              : "A CAR STARTED EARLY"}
          </p>
        </div>
      )}

      {/* The board */}
      <section className="w-full max-w-xl border-4 border-[#FFD23F] bg-[#0A0A12] p-4 shadow-[6px_6px_0_#D62839]">
        {/* Column titles */}
        <div className="grid grid-cols-[2rem_1fr_6rem_8rem] gap-2 pb-3 text-[10px] text-[#9AA3B5]">
          <span>#</span>
          <span>Car</span>
          <span className="text-right">Lap time</span>
          <span className="text-right">Speed</span>
        </div>

        {/* One row per car */}
        {ranked.map((car, index) => (
          <div
            key={car.carId}
            className={
              "grid grid-cols-[2rem_1fr_6rem_8rem] items-center gap-2 border-t-2 border-dashed border-[#262A36] py-3 text-xs " +
              (car.foul
                ? "text-[#FF4D5E]" // red for the car that fouled
                : index === 0 && car.lapTimeS !== null
                  ? "text-[#FFD23F]" // gold for the fastest lap
                  : "text-white")
            }
          >
            <span>{index + 1}</span>
            <span className="flex items-center gap-2">
              <i className={"inline-block h-3 w-3 " + (SWATCH[car.carId] ?? "bg-white")} />
              {car.name}
              {car.foul && (
                <b className="bg-[#FF4D5E] px-1 py-0.5 text-[8px] text-[#0A0A12]">FOUL</b>
              )}
            </span>
            <span className="text-right">
              {car.foul || car.lapTimeS === null ? "--.--" : car.lapTimeS.toFixed(2) + "s"}
            </span>
            <span className="text-right">
              {car.speedKmh === null ? "--" : car.speedKmh.toFixed(1) + " km/h"}
            </span>
          </div>
        ))}

        {/* Status bar */}
        <div className="mt-1 flex items-center gap-2 border-t-2 border-[#262A36] pt-3 text-[10px] text-[#9AA3B5]">
          <i className={"inline-block h-2 w-2 " + statusDot} />
          {statusText}
        </div>
      </section>
    </main>
  );
}