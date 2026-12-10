// Understands what the MAIN board prints and turns it into RaceEvents for racelogic.ts.
//
// The board prints JSON lines, for example:
//   {"type":"status","state":"RED","elapsedSeconds":0.000,"startDetected":false,"sequence":1}
//   {"type":"ack","command":"START","accepted":true,"message":"Race started"}
// It repeats the status line 4 times a second, so we only act when the state CHANGES.
// Older text lines (RED LIGHT, Race time: ...) still work through parseLine().
import type { RaceEvent } from "./types";
import { parseLine } from "./parseLine.ts";

export function createHardwareTranslator() {
  let lastState: string | null = null;

  function fromStatus(msg: Record<string, unknown>): RaceEvent[] {
    const state = String(msg.state ?? "").toUpperCase();
    if (state === lastState) return []; // nothing new
    const previous = lastState;
    lastState = state;

    switch (state) {
      case "RED":
        // A new race: clear the old numbers (idle), then show the red light
        return [
          { type: "status", state: "idle" },
          { type: "light", state: "red" },
        ];
      case "YELLOW":
        return [{ type: "light", state: "yellow" }];
      case "RUNNING": // the green light is on and the timer is running
        return [{ type: "light", state: "green" }];
      case "FALSE_START":
        return [{ type: "foul", car_id: 1 }]; // there is only one car
      case "FINISHED": {
        const lapTimeS = Number(msg.elapsedSeconds);
        if (!Number.isFinite(lapTimeS)) return [];
        return [{ type: "result", car_id: 1, lap_time_s: lapTimeS, speed_kmh: null }];
      }
      case "IDLE":
        // The board went back to idle in the middle of a race (it was restarted): reset the page
        if (previous === "RED" || previous === "YELLOW" || previous === "RUNNING") {
          return [{ type: "status", state: "idle" }];
        }
        return [];
      default:
        return [];
    }
  }

  function fromAck(msg: Record<string, unknown>): RaceEvent[] {
    // The board refused START (a race is already active): forget the last state, so the
    // board's real state is sent to the page again with its next status line.
    if (String(msg.command ?? "").toUpperCase() === "START" && msg.accepted === false) {
      lastState = null;
    }
    return [];
  }

  function translate(text: string): RaceEvent[] {
    const line = text.trim();

    if (!line.startsWith("{")) {
      const event = parseLine(line); // older text lines
      return event ? [event] : [];
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return []; // a broken line
    }
    if (typeof parsed !== "object" || parsed === null) return [];

    const msg = parsed as Record<string, unknown>;
    if (msg.type === "status") return fromStatus(msg);
    if (msg.type === "ack") return fromAck(msg);
    return []; // {"type":"error",...} and anything else
  }

  return { translate };
}