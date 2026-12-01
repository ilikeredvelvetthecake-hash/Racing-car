// Connects the page to the backend through a WebSocket and keeps the race up to date.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Race, RaceEvent } from "./types";
import { applyEvent, initialRace } from "./racelogic.ts";
import { parseLine } from "./parseLine.ts";

const WS_URL = "ws://localhost:8000/ws"; // the address of your FastAPI server

function isRaceEvent(value: unknown): value is RaceEvent {
  if (typeof value !== "object" || value === null) return false;
  const event = value as Record<string, unknown>;

  if (event.type === "status") return event.state === "idle" || event.state === "waiting";
  if (event.type === "light") {
    return event.state === "red" || event.state === "yellow" || event.state === "green";
  }
  if (event.type === "foul") {
    return event.car_id === null || (typeof event.car_id === "number" && Number.isInteger(event.car_id));
  }
  if (event.type === "result") {
    return (
      typeof event.car_id === "number" &&
      Number.isInteger(event.car_id) &&
      typeof event.lap_time_s === "number" &&
      Number.isFinite(event.lap_time_s) &&
      (event.speed_kmh === null ||
        (typeof event.speed_kmh === "number" && Number.isFinite(event.speed_kmh)))
    );
  }
  return false;
}

export function useRace() {
  const [race, setRace] = useState<Race>(initialRace);
  const [connected, setConnected] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let socket: WebSocket;
    let retryTimer: number | undefined;
    let stopped = false;

    function connect() {
      socket = new WebSocket(WS_URL);
      socketRef.current = socket;

      socket.onopen = () => setConnected(true);

      socket.onmessage = (e) => {
        try {
          const payload: unknown = JSON.parse(e.data);
          const event = isRaceEvent(payload)
            ? payload
            : typeof payload === "object" &&
                payload !== null &&
                "text" in payload &&
                typeof payload.text === "string"
              ? parseLine(payload.text)
              : typeof payload === "string"
                ? parseLine(payload)
                : null;
          if (!event) {
            console.warn("Ignoring unrecognized backend message:", e.data);
            return;
          }
          setRace((current) => applyEvent(current, event));
        } catch {
          console.error("Could not read message:", e.data);
        }
      };

      socket.onclose = () => {
        setConnected(false);
        if (!stopped) retryTimer = window.setTimeout(connect, 2000); // try again in 2 s
      };
    }

    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retryTimer);
      socket.close();
    };
  }, []);

  // Send a button press to the backend.
  const send = useCallback((command: "start" | "reset") => {
    const socket = socketRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ command }));
    }
  }, []);

  return { race, connected, send };
}