import { useState } from "react";
import BrightLeaderboard from "./components/BrightLeaderboard.tsx";
import Leaderboard from "./components/Leaderboard.tsx";
import { useRace } from "./useRace.ts";

type UiMode = "bright" | "dark";

const UI_MODE_STORAGE_KEY = "race-ui-mode";

function getInitialUiMode(): UiMode {
  try {
    const saved = window.localStorage.getItem(UI_MODE_STORAGE_KEY);
    if (saved === "dark" || saved === "bright") return saved;
  } catch {
    // Ignore storage access errors
  }
  return "bright";
}

export default function App() {
  const { race, connected, send } = useRace();
  const [uiMode, setUiMode] = useState<UiMode>(getInitialUiMode);

  const toggleUiMode = () => {
    setUiMode((current) => {
      const next: UiMode = current === "bright" ? "dark" : "bright";
      try {
        window.localStorage.setItem(UI_MODE_STORAGE_KEY, next);
      } catch {
        // Ignore storage access errors
      }
      return next;
    });
  };

  if (uiMode === "bright") {
    return (
      <BrightLeaderboard
        race={race}
        connected={connected}
        send={send}
        onToggleTheme={toggleUiMode}
      />
    );
  }

  return (
    <Leaderboard
      race={race}
      connected={connected}
      send={send}
      onToggleTheme={toggleUiMode}
    />
  );
}
