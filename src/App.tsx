import { useEffect, useMemo, useRef } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import { GameCanvas } from "./game/GameCanvas";
import { gameEvents, type PlayerPosition } from "./game/events";

const PLAYER_KEY_STORAGE = "mosslight.playerKey";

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
  const positionTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (save === null) void ensureSave({ playerKey });
  }, [ensureSave, playerKey, save]);

  useEffect(() => {
    const onPosition = (position: PlayerPosition) => {
      window.clearTimeout(positionTimer.current);
      positionTimer.current = window.setTimeout(() => {
        void updatePosition({ playerKey, ...position });
      }, 500);
    };

    gameEvents.on("playerPosition", onPosition);
    return () => {
      window.clearTimeout(positionTimer.current);
      gameEvents.off("playerPosition", onPosition);
    };
  }, [playerKey, updatePosition]);

  const initialPosition = useMemo(
    () => save?.player ?? { x: 384, y: 320, facing: "down" as const },
    [save?.player],
  );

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

      <section className="play-area">
        <GameCanvas initialPosition={initialPosition} />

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
            <span>First light</span>
            <p>Explore the terrace. Farming tools arrive in the next milestone.</p>
          </div>
          <p className="controls">Move with WASD or arrow keys.</p>
        </aside>
      </section>
    </main>
  );
}
