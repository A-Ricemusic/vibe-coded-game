import type { Facing, PlayerPosition } from "../game/events";

export const WORLD_BOUNDS = {
  minX: 48,
  maxX: 1_232,
  minY: 72,
  maxY: 848,
} as const;

export type PlotState = {
  plotId: number;
  cropId?: string;
  stage: number;
  wateredToday: boolean;
};

export type DayState = {
  day: number;
  stamina: number;
  plots: readonly PlotState[];
};

export type MovementInput = {
  horizontal: number;
  vertical: number;
};

export function movePlayer(
  position: PlayerPosition,
  input: MovementInput,
  distance: number,
): PlayerPosition {
  if (
    !Number.isFinite(input.horizontal) ||
    !Number.isFinite(input.vertical) ||
    !Number.isFinite(distance)
  ) {
    return position;
  }
  const inputLength = Math.hypot(input.horizontal, input.vertical);
  if (inputLength === 0 || distance <= 0) return position;

  const horizontal = input.horizontal / inputLength;
  const vertical = input.vertical / inputLength;
  const facing =
    Math.abs(horizontal) > Math.abs(vertical)
      ? horizontal < 0
        ? "left"
        : "right"
      : vertical < 0
        ? "up"
        : "down";

  return {
    x: Math.max(WORLD_BOUNDS.minX, Math.min(WORLD_BOUNDS.maxX, position.x + horizontal * distance)),
    y: Math.max(WORLD_BOUNDS.minY, Math.min(WORLD_BOUNDS.maxY, position.y + vertical * distance)),
    facing,
  };
}

export function clampPlayerPosition(position: { x: number; y: number; facing: Facing }) {
  return {
    x: Math.round(Math.max(WORLD_BOUNDS.minX, Math.min(WORLD_BOUNDS.maxX, position.x))),
    y: Math.round(Math.max(WORLD_BOUNDS.minY, Math.min(WORLD_BOUNDS.maxY, position.y))),
    facing: position.facing,
  };
}

export function advanceDay(state: DayState): DayState {
  return {
    day: state.day + 1,
    stamina: 10,
    plots: state.plots.map((plot) => ({
      ...plot,
      stage: plot.cropId && plot.wateredToday ? plot.stage + 1 : plot.stage,
      wateredToday: false,
    })),
  };
}
