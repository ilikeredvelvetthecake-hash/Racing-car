export type BoardRaceState = "IDLE" | "RED" | "YELLOW" | "RUNNING" | "FINISHED" | "STOPPED";

export type LaneState = "WAITING" | "RUNNING" | "FINISHED" | "FALSE_START";

export type Winner = "NONE" | "A" | "B" | "TIE";

export type LaneId = "A" | "B";

export type RaceCommand = "START" | "STOP";

export type StatusMessage = {
  type: "status";
  state: BoardRaceState;
  elapsedSeconds: number;
  startDetected: boolean;
  sequence: number;
  laneAState: LaneState;
  laneBState: LaneState;
  startDetectedA: boolean;
  startDetectedB: boolean;
  timeA: number | null;
  timeB: number | null;
  winner: Winner;
};

export type AckMessage = {
  type: "ack";
  command: string;
  accepted: boolean;
  message: string;
};

export type ErrorMessage = {
  type: "error";
  message: string;
};

export type StraightRun = {
  id: number;
  run_number: number;
  status: "in_progress" | "completed";
  created_at: string;
  completed_at: string | null;
  car1_status: "Completed" | "Foul" | null;
  car1_time_s: number | null;
  car2_status: "Completed" | "Foul" | null;
  car2_time_s: number | null;
  winner: string | null;
};

export type RunsUpdateMessage = {
  type: "runs_update";
  runs: StraightRun[];
};

export type BoardMessage = StatusMessage | AckMessage | ErrorMessage | RunsUpdateMessage;

export type LaneTelemetry = {
  id: LaneId;
  name: string;
  state: LaneState;
  startDetected: boolean;
  timeS: number | null;
};

export type Race = {
  state: BoardRaceState;
  waitingForHardware: boolean;
  elapsedSeconds: number;
  startDetected: boolean;
  sequence: number;
  laneA: LaneTelemetry;
  laneB: LaneTelemetry;
  winner: Winner;
  lastAck: AckMessage | null;
  lastError: string | null;
  runs: StraightRun[];
};
