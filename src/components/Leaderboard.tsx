import type { BoardRaceState, LaneId, LaneState, LaneTelemetry, Winner } from "../types";
import { useRace } from "../useRace.ts";

const LANE_SWATCH: Record<LaneId, string> = {
  A: "bg-[#FF4D5E]",
  B: "bg-[#3FA9FF]",
};

const LIGHTS = [
  { key: "RED", on: "bg-[#FF4D5E]" },
  { key: "YELLOW", on: "bg-[#FFD23F]" },
  { key: "RUNNING", on: "bg-[#38D96B]" },
] as const;

const RACE_MESSAGES: Record<BoardRaceState, string> = {
  IDLE: "READY",
  RED: "GET READY...",
  YELLOW: "SET...",
  RUNNING: "GO!",
  FINISHED: "RACE FINISHED",
  STOPPED: "RACE STOPPED",
};

const LANE_STATE_LABEL: Record<LaneState, string> = {
  WAITING: "WAITING",
  RUNNING: "RUNNING",
  FINISHED: "FINISHED",
  FALSE_START: "FALSE START",
};

function formatTime(timeS: number | null): string {
  return timeS === null ? "--.---" : `${timeS.toFixed(3)}s`;
}

function formatDelta(lane: LaneTelemetry, other: LaneTelemetry): string | null {
  if (lane.timeS === null || other.timeS === null) return null;
  const diff = lane.timeS - other.timeS;
  if (Math.abs(diff) < 0.0005) return "0.000s";
  const sign = diff > 0 ? "+" : "-";
  return `${sign}${Math.abs(diff).toFixed(3)}s`;
}

function getWinnerBanner(winner: Winner, laneA: LaneTelemetry, laneB: LaneTelemetry) {
  if (winner === "A") {
    return { title: "LANE A WINS!", subtitle: "CHECKERED FLAG", tone: "bg-[#D62839] text-white" };
  }
  if (winner === "B") {
    return { title: "LANE B WINS!", subtitle: "CHECKERED FLAG", tone: "bg-[#1B5EA8] text-white" };
  }
  if (winner === "TIE") {
    return { title: "TIE RACE!", subtitle: "DEAD HEAT", tone: "bg-[#FFD23F] text-[#0A0A12]" };
  }
  if (laneA.state === "FALSE_START" && laneB.state === "FALSE_START") {
    return {
      title: "BOTH LANES FALSE STARTED",
      subtitle: "NO WINNER",
      tone: "bg-[#D62839] text-white",
    };
  }
  return null;
}

export default function Leaderboard() {
  const { race, connected, send } = useRace();
  const {
    state,
    waitingForHardware,
    elapsedSeconds,
    sequence,
    laneA,
    laneB,
    winner,
    lastError,
    runs,
  } = race;

  const raceActive =
    waitingForHardware || state === "RED" || state === "YELLOW" || state === "RUNNING";
  const canStart = connected && !raceActive;
  const canStop = connected && (state === "RED" || state === "YELLOW" || state === "RUNNING");

  const statusMessage = waitingForHardware ? "WAITING FOR HARDWARE..." : RACE_MESSAGES[state];
  const winnerBanner = getWinnerBanner(winner, laneA, laneB);
  const anyFalseStart = laneA.state === "FALSE_START" || laneB.state === "FALSE_START";

  let statusText = "Live";
  let statusDot = "bg-[#38D96B]";
  if (!connected) {
    statusText = "Disconnected";
    statusDot = "bg-[#FF4D5E]";
  } else if (lastError) {
    statusText = `Error: ${lastError}`;
    statusDot = "bg-[#FF4D5E]";
  } else if (anyFalseStart) {
    statusText = "False Start";
    statusDot = "bg-[#FF4D5E]";
  } else if (state === "STOPPED") {
    statusText = "Stopped";
    statusDot = "bg-[#FFD23F]";
  }

  const lanes: Array<{ lane: LaneTelemetry; other: LaneTelemetry }> = [
    { lane: laneA, other: laneB },
    { lane: laneB, other: laneA },
  ];

  const timeDelta =
    laneA.timeS !== null && laneB.timeS !== null
      ? Math.abs(laneA.timeS - laneB.timeS).toFixed(3) + "s"
      : null;

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#2B2E36] p-4 text-white">
      {/* Title */}
      <h1 className="border-b-4 border-[#8F1A26] bg-[#D62839] px-8 py-4 text-center text-lg">
        LEADERBOARD
      </h1>
      <p className="text-2xl text-[#FFD23F]">★★★</p>

      {/* Start lights + status + START / STOP controls */}
      <section className="flex flex-col items-center gap-3">
        <div className="flex gap-3">
          {LIGHTS.map((light) => (
            <i
              key={light.key}
              className={"h-6 w-6 " + (state === light.key ? light.on : "bg-[#0A0A12]")}
            />
          ))}
        </div>

        <p className="text-xs text-[#FFD23F]">{statusMessage}</p>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            onClick={() => send("START")}
            disabled={!canStart}
            className="border-4 border-[#FFD23F] bg-[#D62839] px-8 py-3 text-sm shadow-[4px_4px_0_#8F1A26] enabled:cursor-pointer enabled:hover:bg-[#EF5A69] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {state === "FINISHED" || state === "STOPPED" ? "RACE AGAIN" : "START"}
          </button>

          <button
            onClick={() => send("STOP")}
            disabled={!canStop}
            className="border-4 border-[#9AA3B5] bg-[#161922] px-6 py-3 text-sm text-white shadow-[4px_4px_0_#0A0A12] enabled:cursor-pointer enabled:hover:bg-[#262A36] disabled:cursor-not-allowed disabled:opacity-40"
          >
            STOP
          </button>
        </div>
      </section>

      {/* Winner / Tie / Both False Start Banner */}
      {winnerBanner && (
        <div className={`w-full max-w-2xl border-4 border-[#FFD23F] p-4 text-center ${winnerBanner.tone}`}>
          <p className="text-base">{winnerBanner.title}</p>
          <p className="mt-2 text-[10px] opacity-90">
            {winnerBanner.subtitle}
            {timeDelta ? ` · DELTA ${timeDelta}` : ""}
          </p>
        </div>
      )}

      {/* Side-by-side Lane A & Lane B Telemetry */}
      <section className="w-full max-w-2xl border-4 border-[#FFD23F] bg-[#0A0A12] p-4 shadow-[6px_6px_0_#D62839]">
        <div className="mb-3 flex items-center justify-between border-b-2 border-[#262A36] pb-3 text-[10px] text-[#9AA3B5]">
          <span>RACE #{sequence}</span>
          <span>ELAPSED: {elapsedSeconds.toFixed(3)}s</span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {lanes.map(({ lane, other }) => {
            const isWinner = winner === lane.id || winner === "TIE";
            const isFalseStart = lane.state === "FALSE_START";
            const delta = formatDelta(lane, other);

            return (
              <div
                key={lane.id}
                className={
                  "flex flex-col justify-between gap-3 border-2 p-4 " +
                  (isFalseStart
                    ? "border-[#FF4D5E] bg-[#1A0D12]"
                    : isWinner
                      ? "border-[#FFD23F] bg-[#18160C]"
                      : "border-[#262A36] bg-[#10131C]")
                }
              >
                {/* Lane Header + False-Start / Winner Badge */}
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs">
                    <i className={"inline-block h-3 w-3 " + LANE_SWATCH[lane.id]} />
                    {lane.name.toUpperCase()}
                  </span>

                  {isFalseStart ? (
                    <span className="bg-[#FF4D5E] px-2 py-1 text-[8px] text-[#0A0A12]">
                      FALSE START
                    </span>
                  ) : isWinner ? (
                    <span className="bg-[#FFD23F] px-2 py-1 text-[8px] text-[#0A0A12]">
                      {winner === "TIE" ? "TIE" : "WINNER"}
                    </span>
                  ) : null}
                </div>

                {/* Live / Final Time */}
                <div className="border-y-2 border-dashed border-[#262A36] py-3 text-center">
                  <p
                    className={
                      "text-xl " +
                      (isFalseStart
                        ? "text-[#FF4D5E]"
                        : isWinner
                          ? "text-[#FFD23F]"
                          : "text-white")
                    }
                  >
                    {isFalseStart ? "--.---" : formatTime(lane.timeS)}
                  </p>
                  {delta && !isFalseStart && (
                    <p className="mt-2 text-[10px] text-[#9AA3B5]">DELTA {delta}</p>
                  )}
                </div>

                {/* Lane Telemetry Details */}
                <div className="flex items-center justify-between text-[10px] text-[#9AA3B5]">
                  <span>{LANE_STATE_LABEL[lane.state]}</span>
                  <span className={lane.startDetected ? "text-[#38D96B]" : "text-[#586074]"}>
                    {lane.startDetected ? "START OK" : "WAIT IR"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Status Bar */}
        <div className="mt-4 flex items-center justify-between gap-2 border-t-2 border-[#262A36] pt-3 text-[10px] text-[#9AA3B5]">
          <span className="flex items-center gap-2">
            <i className={"inline-block h-2 w-2 " + statusDot} />
            {statusText}
          </span>
          {timeDelta && <span>SPLIT: {timeDelta}</span>}
        </div>
      </section>

      {/* Persisted Run History (SQLite) */}
      <section className="w-full max-w-2xl border-4 border-[#262A36] bg-[#0A0A12] p-4">
        <div className="mb-3 flex items-center justify-between border-b-2 border-[#262A36] pb-2 text-[10px] text-[#9AA3B5]">
          <span>RECENT RUNS</span>
          <span>{runs.length} SAVED</span>
        </div>

        {runs.length === 0 ? (
          <p className="py-3 text-center text-[10px] text-[#586074]">NO RUNS RECORDED YET</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[10px]">
              <thead>
                <tr className="border-b-2 border-[#262A36] text-[#9AA3B5]">
                  <th className="py-2 pr-3">RUN</th>
                  <th className="py-2 pr-3">LANE A</th>
                  <th className="py-2 pr-3">LANE B</th>
                  <th className="py-2">WINNER</th>
                </tr>
              </thead>
              <tbody>
                {[...runs].reverse().map((run) => (
                  <tr key={run.id} className="border-b border-[#161922] last:border-b-0">
                    <td className="py-2 pr-3 text-[#9AA3B5]">#{run.run_number}</td>
                    <td className="py-2 pr-3">
                      {run.car1_status === "Foul" ? (
                        <span className="text-[#FF4D5E]">FOUL</span>
                      ) : (
                        formatTime(run.car1_time_s)
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      {run.car2_status === "Foul" ? (
                        <span className="text-[#FF4D5E]">FOUL</span>
                      ) : (
                        formatTime(run.car2_time_s)
                      )}
                    </td>
                    <td className="py-2 text-[#FFD23F]">
                      {run.winner === "Car1"
                        ? "LANE A"
                        : run.winner === "Car2"
                          ? "LANE B"
                          : run.winner === "Draw"
                            ? "TIE"
                            : run.winner === "None" || !run.winner
                              ? "--"
                              : run.winner.toUpperCase()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
