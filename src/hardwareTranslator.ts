// Parses and validates 2-lane ESP32 MAIN JSON messages (status, ack, error).
// Non-JSON debug lines are ignored and return null.
import type {
  AckMessage,
  BoardMessage,
  BoardRaceState,
  ErrorMessage,
  LaneState,
  RunsUpdateMessage,
  StatusMessage,
  StraightRun,
  Winner,
} from "./types";

const VALID_RACE_STATES = new Set<BoardRaceState>([
  "IDLE",
  "RED",
  "YELLOW",
  "RUNNING",
  "FINISHED",
  "STOPPED",
]);

const VALID_LANE_STATES = new Set<LaneState>([
  "WAITING",
  "RUNNING",
  "FINISHED",
  "FALSE_START",
]);

const VALID_WINNERS = new Set<Winner>(["NONE", "A", "B", "TIE"]);

function asRaceState(value: unknown): BoardRaceState | null {
  const upper = String(value ?? "").toUpperCase() as BoardRaceState;
  return VALID_RACE_STATES.has(upper) ? upper : null;
}

function asLaneState(value: unknown): LaneState {
  const upper = String(value ?? "").toUpperCase() as LaneState;
  return VALID_LANE_STATES.has(upper) ? upper : "WAITING";
}

function asWinner(value: unknown): Winner {
  const upper = String(value ?? "").toUpperCase() as Winner;
  return VALID_WINNERS.has(upper) ? upper : "NONE";
}

function asNullableTime(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return value;
  }
  return null;
}

function parseStatus(msg: Record<string, unknown>): StatusMessage | null {
  const state = asRaceState(msg.state);
  if (!state) return null;

  const elapsed =
    typeof msg.elapsedSeconds === "number" && Number.isFinite(msg.elapsedSeconds) && msg.elapsedSeconds >= 0
      ? msg.elapsedSeconds
      : 0;
  const sequence =
    typeof msg.sequence === "number" && Number.isInteger(msg.sequence) && msg.sequence >= 0
      ? msg.sequence
      : 0;

  return {
    type: "status",
    state,
    elapsedSeconds: elapsed,
    startDetected: Boolean(msg.startDetected),
    sequence,
    laneAState: asLaneState(msg.laneAState),
    laneBState: asLaneState(msg.laneBState),
    startDetectedA: Boolean(msg.startDetectedA),
    startDetectedB: Boolean(msg.startDetectedB),
    timeA: asNullableTime(msg.timeA),
    timeB: asNullableTime(msg.timeB),
    winner: asWinner(msg.winner),
  };
}

function parseAck(msg: Record<string, unknown>): AckMessage | null {
  if (typeof msg.command !== "string" || typeof msg.accepted !== "boolean") {
    return null;
  }
  return {
    type: "ack",
    command: msg.command,
    accepted: msg.accepted,
    message: typeof msg.message === "string" ? msg.message : "",
  };
}

function parseError(msg: Record<string, unknown>): ErrorMessage | null {
  if (typeof msg.message !== "string") return null;
  return {
    type: "error",
    message: msg.message,
  };
}

function parseRunsUpdate(msg: Record<string, unknown>): RunsUpdateMessage | null {
  if (!Array.isArray(msg.runs)) return null;
  const runs: StraightRun[] = msg.runs.filter(
    (item): item is StraightRun =>
      typeof item === "object" && item !== null && typeof (item as StraightRun).run_number === "number",
  );
  return {
    type: "runs_update",
    runs,
  };
}

export function parseBoardObject(value: unknown): BoardMessage | null {
  if (typeof value !== "object" || value === null) return null;
  const msg = value as Record<string, unknown>;

  if (msg.type === "status") return parseStatus(msg);
  if (msg.type === "ack") return parseAck(msg);
  if (msg.type === "error") return parseError(msg);
  if (msg.type === "runs_update") return parseRunsUpdate(msg);
  return null;
}

export function parseBoardPayload(payload: unknown): BoardMessage | null {
  if (typeof payload === "string") {
    const trimmed = payload.trim();
    if (!trimmed.startsWith("{")) return null;
    try {
      return parseBoardObject(JSON.parse(trimmed));
    } catch {
      return null;
    }
  }

  if (typeof payload === "object" && payload !== null) {
    if ("text" in payload && typeof (payload as Record<string, unknown>).text === "string") {
      return parseBoardPayload((payload as Record<string, unknown>).text);
    }
    return parseBoardObject(payload);
  }

  return null;
}
