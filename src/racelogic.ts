// Pure state transitions for the 2-lane race dashboard.
import type { BoardMessage, LaneId, LaneTelemetry, Race } from "./types";

function makeLane(id: LaneId, name: string): LaneTelemetry {
  return {
    id,
    name,
    state: "WAITING",
    startDetected: false,
    timeS: null,
  };
}

export function initialRace(): Race {
  return {
    state: "IDLE",
    waitingForHardware: false,
    elapsedSeconds: 0,
    startDetected: false,
    sequence: 0,
    laneA: makeLane("A", "Lane A"),
    laneB: makeLane("B", "Lane B"),
    winner: "NONE",
    lastAck: null,
    lastError: null,
    runs: [],
  };
}

export function applyBoardMessage(race: Race, message: BoardMessage): Race {
  switch (message.type) {
    case "status":
      return {
        ...race,
        state: message.state,
        waitingForHardware: false,
        elapsedSeconds: message.elapsedSeconds,
        startDetected: message.startDetected,
        sequence: message.sequence,
        laneA: {
          ...race.laneA,
          state: message.laneAState,
          startDetected: message.startDetectedA,
          timeS: message.timeA,
        },
        laneB: {
          ...race.laneB,
          state: message.laneBState,
          startDetected: message.startDetectedB,
          timeS: message.timeB,
        },
        winner: message.winner,
        lastError: null,
      };

    case "ack":
      return {
        ...race,
        waitingForHardware: message.accepted ? race.waitingForHardware : false,
        lastAck: message,
      };

    case "error":
      return {
        ...race,
        waitingForHardware: false,
        lastError: message.message,
      };

    case "runs_update":
      return {
        ...race,
        runs: message.runs,
      };
  }
}

export function markWaitingForHardware(race: Race): Race {
  return {
    ...race,
    waitingForHardware: true,
    lastError: null,
  };
}
