import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import { GameCanvas } from "./game/GameCanvas";
import { gameEvents, type PlayerPosition } from "./game/events";
import { createPositionSaveScheduler } from "./game/positionSaveScheduler";
import {
  FishingOverlay,
  type FishingGateway,
  type FishingSnapshot,
} from "./game/fishing/FishingOverlay";

const PLAYER_KEY_STORAGE = "mosslight.playerKey";
const EMPTY_FISHING_SNAPSHOT: FishingSnapshot = {
  state: "idle",
  speciesId: "",
  invitation: "",
  harmony: 0,
  fray: 0,
  requestedDisposition: "",
  commitStatus: "idle",
  canonicalOutcome: "",
};

function getPlayerKey() {
  const existing = localStorage.getItem(PLAYER_KEY_STORAGE);
  if (existing) return existing;

  const key = crypto.randomUUID();
  localStorage.setItem(PLAYER_KEY_STORAGE, key);
  return key;
}

export function App() {
  const playerKey = useMemo(getPlayerKey, []);
  const save = useQuery(api.saves.load, { playerKey });
  const ensureSave = useMutation(api.saves.ensure);
  const updatePosition = useMutation(api.saves.updatePosition);
  const startFishing = useMutation(api.fishing.startFishing);
  const completeFishing = useMutation(api.fishing.completeFishing);
  const abandonAttempt = useMutation(api.fishing.abandonAttempt);
  const recoverOpenAttempt = useMutation(api.fishing.recoverOpenAttempt);
  const setFishingComfort = useMutation(api.fishing.setComfort);
  const fishingContext = useQuery(
    api.fishing.getContext,
    save ? { playerKey, habitatId: "terrace_pond" } : "skip",
  );
  const fishingCollection = fishingContext?.collection;
  const [fishingSnapshot, setFishingSnapshot] = useState(EMPTY_FISHING_SNAPSHOT);
  const fishingGateway = useMemo<FishingGateway>(
    () => ({
      startFishing,
      completeFishing,
      abandonAttempt,
      recoverOpenAttempt,
      setComfort: setFishingComfort,
    }),
    [abandonAttempt, completeFishing, recoverOpenAttempt, setFishingComfort, startFishing],
  );
  const updateFishingSnapshot = useCallback((snapshot: FishingSnapshot) => {
    setFishingSnapshot(snapshot);
  }, []);

  useEffect(() => {
    if (save === null) {
      void ensureSave({ playerKey }).catch((error: unknown) => {
        console.error("Unable to initialize the game save", error);
      });
    }
  }, [ensureSave, playerKey, save]);

  useEffect(() => {
    const scheduler = createPositionSaveScheduler({
      save: async (position) => {
        await updatePosition({ playerKey, ...position });
      },
      onError: (error) => console.error("Unable to save player position", error),
    });
    const onPosition = (position: PlayerPosition) => scheduler.push(position);
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") void scheduler.flush();
    };

    gameEvents.on("playerPosition", onPosition);
    window.addEventListener("pagehide", scheduler.flush);
    document.addEventListener("visibilitychange", flushWhenHidden);
    return () => {
      gameEvents.off("playerPosition", onPosition);
      window.removeEventListener("pagehide", scheduler.flush);
      document.removeEventListener("visibilitychange", flushWhenHidden);
      void scheduler.flush();
    };
  }, [playerKey, updatePosition]);

  return (
    <main className="game-shell">
      <header className="game-header">
        <div>
          <p className="eyebrow">A cozy restoration tale</p>
          <h1>Mosslight Terrace</h1>
        </div>
        <div className="save-state" aria-live="polite">
          <span className={save ? "status-dot ready" : "status-dot"} />
          {save ? "Convex save connected" : "Preparing terrace…"}
        </div>
      </header>

      <section
        className="play-area"
        data-fishing-state={fishingSnapshot.state}
        data-fishing-species-id={fishingSnapshot.speciesId}
        data-fishing-invitation={fishingSnapshot.invitation}
        data-fishing-harmony={fishingSnapshot.harmony}
        data-fishing-fray={fishingSnapshot.fray}
        data-fishing-requested-disposition={fishingSnapshot.requestedDisposition}
        data-fishing-commit-status={fishingSnapshot.commitStatus}
        data-fishing-canonical-outcome={fishingSnapshot.canonicalOutcome}
      >
        {save ? (
          <GameCanvas initialPosition={save.player} />
        ) : (
          <div className="game-loading" role="status">
            Waking the terrace…
          </div>
        )}

        {save && (
          <FishingOverlay
            playerKey={playerKey}
            day={save.day}
            gateway={fishingGateway}
            collection={fishingCollection}
            context={fishingContext}
            onSnapshot={updateFishingSnapshot}
          />
        )}

        <aside className="hud" aria-label="Farm status">
          <div className="day-card">
            <span>Day</span>
            <strong>{save?.day ?? 1}</strong>
          </div>
          <dl>
            <div>
              <dt>Stamina</dt>
              <dd>{save?.stamina ?? 10} / 10</dd>
            </div>
            <div>
              <dt>Shells</dt>
              <dd>{save?.coins ?? 24}</dd>
            </div>
            <div>
              <dt>Beacon</dt>
              <dd>Dark</dd>
            </div>
          </dl>
          <div className="quest-card">
            <span>Rippleweave chorus</span>
            <p>Find the long dock and listen for the pond's many voices.</p>
          </div>
          <div className="collection-card" aria-label="Fish collection summary">
            <span>Field journal</span>
            <strong>
              {fishingCollection?.discoveredSpecies ?? 0} /{" "}
              {fishingCollection?.catalogSpecies ?? 324}
            </strong>
            <small>species discovered</small>
          </div>
          <p className="controls">Move with WASD or arrow keys. Press E at the dock.</p>
        </aside>
      </section>
    </main>
  );
}
