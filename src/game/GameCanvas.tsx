import { useEffect, useRef } from "react";
import * as Phaser from "phaser";
import { TerraceScene } from "./scenes/TerraceScene";
import type { PlayerPosition } from "./events";

type GameCanvasProps = {
  initialPosition: PlayerPosition;
};

export function GameCanvas({ initialPosition }: GameCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const initialPositionRef = useRef(initialPosition);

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
      scene: [TerraceScene],
      callbacks: {
        postBoot: (bootedGame) => {
          bootedGame.scene.start("terrace", initialPositionRef.current);
        },
      },
    });

    return () => {
      game.destroy(true);
      container.replaceChildren();
    };
  }, []);

  return (
    <div ref={containerRef} className="game-canvas" aria-label="Mosslight Terrace game world" />
  );
}
