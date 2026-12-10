// Connects the page to the backend through a WebSocket and keeps the race up to date.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Race, RaceEvent } from "./types";
import { applyEvent, initialRace } from "./racelogic.ts";
import { createHardwareTranslator } from "./hardwareTranslator.ts";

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
    const translator = createHardwareTranslator(); // remembers the board's last state

    function connect() {
      const ws = new WebSocket(WS_URL);
      socket = ws;
      socketRef.current = ws;

      // React runs this effect twice while developing, which creates a first socket that is
      // closed again. Only the newest socket may change the "connected" state.
      ws.onopen = () => {
        if (socketRef.current === ws) setConnected(true);
      };

      ws.onmessage = (e) => {
        try {
          const payload: unknown = JSON.parse(e.data);

          let events: RaceEvent[] = [];
          if (isRaceEvent(payload)) {
            events = [payload]; // a ready-made event
          } else if (
            typeof payload === "object" &&
            payload !== null &&
            "text" in payload &&
            typeof payload.text === "string"
          ) {
            events = translator.translate(payload.text); // a line printed by the board
          } else if (typeof payload === "string") {
            events = translator.translate(payload);
          }

          if (events.length === 0) return; // nothing new (the board repeats its status)
          setRace((current) => events.reduce((race, event) => applyEvent(race, event), current));
        } catch {
          console.error("Could not read message:", e.data);
        }
      };

      ws.onclose = () => {
        if (socketRef.current !== ws) return; // an old socket closing: ignore it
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
      // Show "waiting for hardware" right away, the board's answer follows
      if (command === "start") {
        setRace((current) => applyEvent(current, { type: "status", state: "waiting" }));
      }
    }
  }, []);

  return { race, connected, send };
}