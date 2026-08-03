import type { PlayableAreaId } from "../../world";
import type { PlayerPosition } from "../events";
import type { WorldSceneOptions } from "../scenes/WorldScene";

export type GameCanvasWorldProps = {
  readonly initialPosition: PlayerPosition;
  readonly initialAreaId?: PlayableAreaId;
  readonly initialSpawnId?: string;
  readonly day?: number;
  readonly worldFlags?: readonly string[];
  readonly reducedMotion?: boolean;
};

const EMPTY_WORLD_FLAGS: readonly string[] = [];

export function createWorldSceneOptions(props: GameCanvasWorldProps): WorldSceneOptions {
  return {
    initialPosition: props.initialPosition,
    initialAreaId: props.initialAreaId ?? "mosslight_terrace",
    initialSpawnId: props.initialSpawnId,
    day: props.day ?? 1,
    flags: props.worldFlags ?? EMPTY_WORLD_FLAGS,
    reducedMotion: props.reducedMotion ?? false,
  };
}
