import type { BoardRaceState, LaneId, LaneState, LaneTelemetry, Race, RaceCommand, Winner } from "../types";

export type BrightLeaderboardProps = {
  race: Race;
  connected: boolean;
  send: (command: RaceCommand) => void;
  onToggleTheme?: () => void;
};

const LANE_SWATCH: Record<LaneId, string> = {
  A: "bg-[#D62839]",
  B: "bg-[#1B5EA8]",
};

const LIGHTS = [
  { key: "RED", on: "bg-[#E5384B]" },
  { key: "YELLOW", on: "bg-[#F5B700]" },
  { key: "RUNNING", on: "bg-[#16A34A]" },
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

function getWinnerBanner(winner: Winner, laneA: LaneTelemetry, laneB: LaneTelemetry) {
  if (winner === "A") {
    return { title: "LANE A WINS!", subtitle: "CHECKERED FLAG", tone: "bg-[#D62839] text-white" };
  }
  if (winner === "B") {
    return { title: "LANE B WINS!", subtitle: "CHECKERED FLAG", tone: "bg-[#1B5EA8] text-white" };
  }
  if (winner === "TIE") {
    return { title: "TIE RACE!", subtitle: "DEAD HEAT", tone: "bg-[#FFD23F] text-[#11131A]" };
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

export default function BrightLeaderboard({
  race,
  connected,
  send,
  onToggleTheme,
}: BrightLeaderboardProps) {
  const {
    state,
    waitingForHardware,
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
  let statusDot = "bg-[#16A34A]";
  if (!connected) {
    statusText = "Disconnected";
    statusDot = "bg-[#DC2626]";
  } else if (lastError) {
    statusText = `Error: ${lastError}`;
    statusDot = "bg-[#DC2626]";
  } else if (anyFalseStart) {
    statusText = "False Start";
    statusDot = "bg-[#DC2626]";
  } else if (state === "STOPPED") {
    statusText = "Stopped";
    statusDot = "bg-[#D97706]";
  }

  const lanes: Array<{ lane: LaneTelemetry }> = [
    { lane: laneA },
    { lane: laneB },
  ];

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center gap-4 bg-[#E9EDF5] p-4 text-[#11131A]">
      {onToggleTheme && (
        <button
          type="button"
          onClick={onToggleTheme}
          className="cursor-pointer self-end border-2 border-[#11131A] bg-white px-3 py-2 text-[10px] text-[#11131A] shadow-[3px_3px_0_#D62839] hover:bg-[#F3F5FA] sm:absolute sm:top-4 sm:right-4"
        >
          DARK UI
        </button>
      )}

      {/* Title */}
      <h1 className="border-b-4 border-[#8F1A26] bg-[#D62839] px-8 py-4 text-center text-lg text-white">
        LEADERBOARD
      </h1>
      <p className="text-2xl text-[#D98200]">★★★</p>

      {/* Start lights + status + START / STOP controls */}
      <section className="flex flex-col items-center gap-3">
        <div className="flex gap-3">
          {LIGHTS.map((light) => (
            <i
              key={light.key}
              className={"h-6 w-6 " + (state === light.key ? light.on : "bg-[#CBD2DF]")}
            />
          ))}
        </div>

        <p className="text-xs text-[#B45309]">{statusMessage}</p>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            onClick={() => send("START")}
            disabled={!canStart}
            className="border-4 border-[#11131A] bg-[#D62839] px-8 py-3 text-sm text-white shadow-[4px_4px_0_#8F1A26] enabled:cursor-pointer enabled:hover:bg-[#EF5A69] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {state === "FINISHED" || state === "STOPPED" ? "RACE AGAIN" : "START"}
          </button>

          <button
            onClick={() => send("STOP")}
            disabled={!canStop}
            className="border-4 border-[#11131A] bg-white px-6 py-3 text-sm text-[#11131A] shadow-[4px_4px_0_#94A3B8] enabled:cursor-pointer enabled:hover:bg-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-40"
          >
            STOP
          </button>
        </div>
      </section>

      {/* Winner / Tie / Both False Start Banner */}
      {winnerBanner && (
        <div className={`w-full max-w-2xl border-4 border-[#11131A] p-4 text-center ${winnerBanner.tone}`}>
          <p className="text-base">{winnerBanner.title}</p>
          <p className="mt-2 text-[10px] opacity-90">{winnerBanner.subtitle}</p>
        </div>
      )}

      {/* Side-by-side Lane A & Lane B Telemetry */}
      <section className="w-full max-w-2xl border-4 border-[#11131A] bg-white p-4 shadow-[6px_6px_0_#D62839]">
        <div className="mb-3 flex items-center justify-between border-b-2 border-[#D8DEE9] pb-3 text-[10px] text-[#4B5568]">
          <span>RACE #{sequence}</span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {lanes.map(({ lane }) => {
            const isWinner = winner === lane.id || winner === "TIE";
            const isFalseStart = lane.state === "FALSE_START";

            return (
              <div
                key={lane.id}
                className={
                  "flex flex-col justify-between gap-3 border-2 p-4 " +
                  (isFalseStart
                    ? "border-[#DC2626] bg-[#FEF2F2]"
                    : isWinner
                      ? "border-[#D98200] bg-[#FFFBEB]"
                      : "border-[#CBD5E1] bg-[#F7F9FC]")
                }
              >
                {/* Lane Header + False-Start / Winner Badge */}
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs">
                    <i className={"inline-block h-3 w-3 " + LANE_SWATCH[lane.id]} />
                    {lane.name.toUpperCase()}
                  </span>

                  {isFalseStart ? (
                    <span className="bg-[#DC2626] px-2 py-1 text-[8px] text-white">
                      FALSE START
                    </span>
                  ) : isWinner ? (
                    <span className="bg-[#FFD23F] px-2 py-1 text-[8px] text-[#11131A]">
                      {winner === "TIE" ? "TIE" : "WINNER"}
                    </span>
                  ) : null}
                </div>

                {/* Live / Final Time */}
                <div className="border-y-2 border-dashed border-[#CBD5E1] py-3 text-center">
                  <p
                    className={
                      "text-xl " +
                      (isFalseStart
                        ? "text-[#DC2626]"
                        : isWinner
                          ? "text-[#B45309]"
                          : "text-[#11131A]")
                    }
                  >
                    {isFalseStart ? "--.---" : formatTime(lane.timeS)}
                  </p>
                </div>

                {/* Lane Telemetry Details */}
                <div className="flex items-center justify-between text-[10px] text-[#4B5568]">
                  <span>{LANE_STATE_LABEL[lane.state]}</span>
                  <span className={lane.startDetected ? "text-[#15803D]" : "text-[#94A3B8]"}>
                    {lane.startDetected ? "START OK" : "WAIT IR"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Status Bar */}
        <div className="mt-4 flex items-center justify-between gap-2 border-t-2 border-[#D8DEE9] pt-3 text-[10px] text-[#4B5568]">
          <span className="flex items-center gap-2">
            <i className={"inline-block h-2 w-2 " + statusDot} />
            {statusText}
          </span>
        </div>
      </section>

      {/* Persisted Run History (SQLite) */}
      <section className="w-full max-w-2xl border-4 border-[#11131A] bg-white p-4">
        <div className="mb-3 flex items-center justify-between border-b-2 border-[#D8DEE9] pb-2 text-[10px] text-[#4B5568]">
          <span>RECENT RUNS</span>
          <span>{runs.length} SAVED</span>
        </div>

        {runs.length === 0 ? (
          <p className="py-3 text-center text-[10px] text-[#64748B]">NO RUNS RECORDED YET</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[10px]">
              <thead>
                <tr className="border-b-2 border-[#D8DEE9] text-[#4B5568]">
                  <th className="py-2 pr-3">RUN</th>
                  <th className="py-2 pr-3">LANE A</th>
                  <th className="py-2 pr-3">LANE B</th>
                  <th className="py-2">WINNER</th>
                </tr>
              </thead>
              <tbody>
                {[...runs].reverse().map((run) => (
                  <tr key={run.id} className="border-b border-[#E2E8F0] last:border-b-0">
                    <td className="py-2 pr-3 text-[#4B5568]">#{run.run_number}</td>
                    <td className="py-2 pr-3">
                      {run.car1_status === "Foul" ? (
                        <span className="text-[#DC2626]">FOUL</span>
                      ) : (
                        formatTime(run.car1_time_s)
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      {run.car2_status === "Foul" ? (
                        <span className="text-[#DC2626]">FOUL</span>
                      ) : (
                        formatTime(run.car2_time_s)
                      )}
                    </td>
                    <td className="py-2 text-[#B45309]">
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
