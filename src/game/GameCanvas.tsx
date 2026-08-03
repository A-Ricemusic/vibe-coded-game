import { useEffect, useRef } from "react";
import * as Phaser from "phaser";
import { WorldScene } from "./scenes/WorldScene";
import { createWorldSceneOptions, type GameCanvasWorldProps } from "./world/sceneOptions";

export type GameCanvasProps = GameCanvasWorldProps;

const EMPTY_WORLD_FLAGS: readonly string[] = [];

export function GameCanvas({
  initialPosition,
  initialAreaId = "mosslight_terrace",
  initialSpawnId,
  day = 1,
  worldFlags = EMPTY_WORLD_FLAGS,
  reducedMotion = false,
}: GameCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const initialPositionRef = useRef(initialPosition);
  const initialWorldRef = useRef(
    createWorldSceneOptions({
      initialPosition,
      initialAreaId,
      initialSpawnId,
      day,
      worldFlags,
      reducedMotion,
    }),
  );

  useEffect(() => {
    if (!containerRef.current) return;
    const container = containerRef.current;
    container.replaceChildren();

    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: container,
      width: 960,
      height: 640,
      backgroundColor: "#122d2a",
      pixelArt: true,
      scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH,
      },
      scene: [
        new WorldScene({ ...initialWorldRef.current, initialPosition: initialPositionRef.current }),
      ],
    });

    return () => {
      game.destroy(true);
      container.replaceChildren();
    };
  }, []);

  return (
    <div ref={containerRef} className="game-canvas" aria-label="Mosslight living game world" />
  );
}
