import type { AreaDefinition, WildlifeSpeciesId, WorldBounds, WorldPoint } from "./types";

export const WILDLIFE_FIXED_TICK_MS = 100;
export const MAX_WILDLIFE_PER_AREA = 8;
export const REDUCED_MOTION_WILDLIFE_CAP = 2;
export const WILDLIFE_SIMULATION_MARGIN = 160;

export type WildlifeMode = "idle" | "wander" | "flee" | "sleep";
export type WildlifeBehavior =
  | "hop"
  | "flutter"
  | "perch"
  | "stalk"
  | "dart"
  | "skitter"
  | "trundle"
  | "cling"
  | "glow";

export const WILDLIFE_BEHAVIOR_BY_SPECIES = {
  terrace_frog: "hop",
  lampmoth: "flutter",
  terrace_finch: "perch",
  reedwake_heron: "stalk",
  dragonfly: "dart",
  mudskipper: "skitter",
  glassbeetle: "trundle",
  dew_gecko: "cling",
  glowmoth: "glow",
} as const satisfies Readonly<Record<WildlifeSpeciesId, WildlifeBehavior>>;

export type WildlifeState = WorldPoint & {
  readonly id: string;
  readonly speciesId: WildlifeSpeciesId;
  readonly behavior: WildlifeBehavior;
  readonly recipeIndex: number;
  readonly anchorIndex: number;
  readonly mode: WildlifeMode;
  readonly sleeping: boolean;
  readonly color: number;
  readonly speed: number;
};

function hashText(value: string): number {
  let hash = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return hash >>> 0;
}

function seededIndex(seed: string, length: number): number {
  return length === 0 ? 0 : hashText(seed) % length;
}

export function createWildlifeStates(input: {
  readonly area: AreaDefinition;
  readonly day: number;
  readonly reducedMotion: boolean;
}): readonly WildlifeState[] {
  const cap = input.reducedMotion ? REDUCED_MOTION_WILDLIFE_CAP : MAX_WILDLIFE_PER_AREA;
  const recipes = input.area.wildlife;
  const remaining = recipes.map((recipe) => recipe.count);
  const ordinalByRecipe = recipes.map(() => 0);
  const recipeStart =
    recipes.length === 0
      ? 0
      : (((Math.trunc(input.day) - 1) % recipes.length) + recipes.length) % recipes.length;
  const states: WildlifeState[] = [];

  while (states.length < cap && remaining.some((count) => count > 0)) {
    for (let offset = 0; offset < recipes.length && states.length < cap; offset += 1) {
      const recipeIndex = (recipeStart + offset) % recipes.length;
      const recipe = recipes[recipeIndex];
      if (!recipe || remaining[recipeIndex] === 0) continue;
      const ordinal = ordinalByRecipe[recipeIndex] ?? 0;
      const id = `${input.area.id}:${recipe.speciesId}:${ordinal}`;
      const anchorIndex = seededIndex(`${id}:${input.day}`, recipe.anchors.length);
      const anchor = recipe.anchors[anchorIndex] ?? {
        x: input.area.bounds.minX,
        y: input.area.bounds.minY,
      };
      states.push({
        id,
        speciesId: recipe.speciesId,
        behavior: WILDLIFE_BEHAVIOR_BY_SPECIES[recipe.speciesId],
        recipeIndex,
        anchorIndex,
        mode: "idle",
        sleeping: false,
        x: anchor.x,
        y: anchor.y,
        color: recipe.color,
        speed: recipe.speed,
      });
      remaining[recipeIndex] = Math.max(0, (remaining[recipeIndex] ?? 0) - 1);
      ordinalByRecipe[recipeIndex] = ordinal + 1;
    }
  }
  return states;
}

function moveToward(current: WorldPoint, target: WorldPoint, distance: number): WorldPoint {
  const dx = target.x - current.x;
  const dy = target.y - current.y;
  const length = Math.hypot(dx, dy);
  if (length === 0 || length <= distance) return target;
  return { x: current.x + (dx / length) * distance, y: current.y + (dy / length) * distance };
}

export function isWildlifeInSimulationRange(point: WorldPoint, bounds: WorldBounds): boolean {
  return (
    point.x >= bounds.minX - WILDLIFE_SIMULATION_MARGIN &&
    point.x <= bounds.maxX + WILDLIFE_SIMULATION_MARGIN &&
    point.y >= bounds.minY - WILDLIFE_SIMULATION_MARGIN &&
    point.y <= bounds.maxY + WILDLIFE_SIMULATION_MARGIN
  );
}

const BEHAVIOR_SPEED_MULTIPLIER = {
  hop: 0.9,
  flutter: 1.15,
  perch: 0.7,
  stalk: 0.45,
  dart: 1.55,
  skitter: 1.35,
  trundle: 0.55,
  cling: 0.75,
  glow: 0.95,
} as const satisfies Readonly<Record<WildlifeBehavior, number>>;

export function stepWildlife(input: {
  readonly area: AreaDefinition;
  readonly states: readonly WildlifeState[];
  readonly player: WorldPoint;
  readonly tick: number;
  readonly reducedMotion: boolean;
  readonly simulationBounds?: WorldBounds;
}): readonly WildlifeState[] {
  return input.states.map((state) => {
    if (input.simulationBounds && !isWildlifeInSimulationRange(state, input.simulationBounds)) {
      return state.sleeping && state.mode === "sleep"
        ? state
        : { ...state, sleeping: true, mode: "sleep" };
    }
    const recipe = input.area.wildlife[state.recipeIndex];
    if (!recipe || recipe.anchors.length === 0) return state;
    const playerDistance = Math.hypot(state.x - input.player.x, state.y - input.player.y);
    const canFlee = !input.reducedMotion && playerDistance < 70;
    const decisionPeriod = state.behavior === "dart" ? 6 : state.behavior === "stalk" ? 18 : 10;
    const changeDecision = input.tick % decisionPeriod === seededIndex(state.id, decisionPeriod);
    let anchorIndex = state.anchorIndex;
    if (changeDecision && !canFlee) {
      anchorIndex = seededIndex(`${state.id}:${input.tick}`, recipe.anchors.length);
    }
    const anchor = recipe.anchors[anchorIndex] ?? recipe.anchors[0];
    if (!anchor) return state;
    const target = canFlee
      ? {
          x: state.x + (state.x - input.player.x || 1) * 2,
          y: state.y + (state.y - input.player.y || 1) * 2,
        }
      : anchor;
    const mode: WildlifeMode = canFlee
      ? "flee"
      : Math.hypot(state.x - anchor.x, state.y - anchor.y) < 2
        ? "idle"
        : "wander";
    const distance =
      (state.speed * BEHAVIOR_SPEED_MULTIPLIER[state.behavior] * WILDLIFE_FIXED_TICK_MS) / 1_000;
    const next =
      input.reducedMotion && mode === "idle" ? state : moveToward(state, target, distance);
    return { ...state, x: next.x, y: next.y, anchorIndex, mode, sleeping: false };
  });
}
