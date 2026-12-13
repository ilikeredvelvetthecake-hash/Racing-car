// Connects the dashboard to the FastAPI WebSocket and maintains 2-lane race state.
import { useCallback, useEffect, useRef, useState } from "react";
import { parseBoardPayload } from "./hardwareTranslator.ts";
import { applyBoardMessage, initialRace, markWaitingForHardware } from "./racelogic.ts";
import type { Race, RaceCommand } from "./types";

const WS_URL = "ws://localhost:8000/ws"; // FastAPI WebSocket endpoint

export function useRace() {
  const [race, setRace] = useState<Race>(initialRace);
  const [connected, setConnected] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let socket: WebSocket;
    let retryTimer: number | undefined;
    let stopped = false;

    function connect() {
      const ws = new WebSocket(WS_URL);
      socket = ws;
      socketRef.current = ws;

      ws.onopen = () => {
        if (socketRef.current === ws) setConnected(true);
      };

      ws.onmessage = (e) => {
        try {
          const payload: unknown = JSON.parse(e.data);
          const message = parseBoardPayload(payload);
          if (!message) return; // ignore non-JSON debug lines or unrecognized messages
          setRace((current) => applyBoardMessage(current, message));
        } catch {
          console.error("Could not read WebSocket message:", e.data);
        }
      };

      ws.onclose = () => {
        if (socketRef.current !== ws) return;
        setConnected(false);
        if (!stopped) retryTimer = window.setTimeout(connect, 2000);
      };
    }

    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retryTimer);
      socket.close();
    };
  }, []);

  const send = useCallback((command: RaceCommand) => {
    const socket = socketRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ command }));
      if (command === "START") {
        setRace((current) => markWaitingForHardware(current));
      }
    }
  }, []);

  return { race, connected, send };
}
