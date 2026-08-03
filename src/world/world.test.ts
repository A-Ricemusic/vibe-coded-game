import { describe, expect, it } from "vitest";
import {
  DOCK_HABITATS,
  MAX_WILDLIFE_PER_AREA,
  PLAYABLE_AREA_IDS,
  REDUCED_MOTION_WILDLIFE_CAP,
  WILDLIFE_FIXED_TICK_MS,
  WILDLIFE_BEHAVIOR_BY_SPECIES,
  WILDLIFE_SIMULATION_MARGIN,
  WORLD_AREA_REGISTRY,
  WORLD_DOCKS,
  WORLD_PORTALS,
  calculateWorldMovement,
  createWildlifeStates,
  getCollisionVisualKind,
  getPlayableArea,
  nearestWorldInteraction,
  resolvePortalDestination,
  resolveWorldMovement,
  stepWildlife,
  validateWorldRegistry,
  type AreaDefinition,
  type CollisionShape,
} from "./index";

describe("playable world registry", () => {
  it("exposes exactly the three built areas without pretending lore-only regions are playable", () => {
    expect(PLAYABLE_AREA_IDS).toEqual([
      "mosslight_terrace",
      "reedwake_crossing",
      "siltglass_conservatory",
    ]);
    expect(Object.keys(WORLD_AREA_REGISTRY)).toEqual(PLAYABLE_AREA_IDS);
    expect(PLAYABLE_AREA_IDS).not.toContain("halo_reach");
    expect(validateWorldRegistry()).toEqual({ valid: true, issues: [] });
  });

  it("gives every collision an exact, visually legible rendering contract", () => {
    const collisions: CollisionShape[] = [];
    for (const areaId of PLAYABLE_AREA_IDS)
      collisions.push(...WORLD_AREA_REGISTRY[areaId].collisions);
    expect(collisions).toHaveLength(23);
    expect(
      collisions.every((collision) => getCollisionVisualKind(collision.id) !== undefined),
    ).toBe(true);
    expect(getCollisionVisualKind("reedwake_island_east")).toBe("island");
    expect(
      WORLD_AREA_REGISTRY.siltglass_conservatory.collisions
        .filter((collision) => collision.id.includes("wall"))
        .every((collision) => getCollisionVisualKind(collision.id) === "glass-wall"),
    ).toBe(true);
  });

  it("keeps the settled reciprocal travel graph and semantic Siltglass lock", () => {
    expect(WORLD_PORTALS.map(({ id }) => id)).toEqual([
      "terrace_to_reedwake",
      "reedwake_to_terrace",
      "reedwake_to_siltglass",
      "siltglass_to_reedwake",
    ]);
    expect(
      resolvePortalDestination({
        sourceAreaId: "mosslight_terrace",
        portalId: "terrace_to_reedwake",
        flags: new Set(),
      }),
    ).toMatchObject({
      destinationAreaId: "reedwake_crossing",
      destinationSpawn: { id: "reedwake_from_terrace", x: 144, y: 480 },
    });
    expect(() =>
      resolvePortalDestination({
        sourceAreaId: "reedwake_crossing",
        portalId: "reedwake_to_siltglass",
        flags: new Set(["olo_intro"]),
      }),
    ).toThrow(/glassway_tuned/);
    expect(
      resolvePortalDestination({
        sourceAreaId: "reedwake_crossing",
        portalId: "reedwake_to_siltglass",
        flags: new Set(["glassway_tuned"]),
      }),
    ).toMatchObject({
      destinationAreaId: "siltglass_conservatory",
      destinationSpawn: { id: "siltglass_from_reedwake", x: 640, y: 792 },
    });
    expect(() =>
      resolvePortalDestination({
        sourceAreaId: "mosslight_terrace",
        portalId: "siltglass_to_reedwake",
        flags: new Set(),
      }),
    ).toThrow(/current playable area/);
  });

  it("maps all five visible docks to their exact existing fishing habitats", () => {
    expect(WORLD_DOCKS).toHaveLength(5);
    expect(DOCK_HABITATS).toEqual({
      terrace_pond_dock: "terrace_pond",
      beacon_rill_dock: "beacon_rill",
      reed_channels_dock: "reed_channels",
      open_crossing_dock: "open_crossing",
      siltglass_pool_dock: "siltglass_pools",
    });
  });

  it("keeps every dense area at or below the eight-animal performance budget", () => {
    for (const areaId of PLAYABLE_AREA_IDS) {
      const area = getPlayableArea(areaId);
      expect(area.wildlife.reduce((total, recipe) => total + recipe.count, 0)).toBeLessThanOrEqual(
        MAX_WILDLIFE_PER_AREA,
      );
      expect(area.props.length).toBeGreaterThanOrEqual(8);
      expect(area.docks.length).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("world movement and interaction", () => {
  it("normalizes diagonals independently from area dimensions", () => {
    const movement = calculateWorldMovement({
      horizontal: 1,
      vertical: -1,
      distance: 50,
      facing: "down",
    });
    expect(Math.hypot(movement.delta.x, movement.delta.y)).toBeCloseTo(50);
    expect(movement.facing).toBe("up");
  });

  it("slides along collision faces instead of entering a blocker", () => {
    const area = {
      bounds: { minX: 0, maxX: 100, minY: 0, maxY: 100 },
      collisions: [{ id: "block", kind: "rect" as const, x: 50, y: 30, width: 20, height: 40 }],
    };
    expect(
      resolveWorldMovement({ area, current: { x: 40, y: 20 }, delta: { x: 20, y: 20 }, radius: 5 }),
    ).toEqual({ x: 60, y: 20 });
    expect(
      resolveWorldMovement({ area, current: { x: 30, y: 50 }, delta: { x: 30, y: 20 }, radius: 5 }),
    ).toEqual({ x: 30, y: 70 });
  });

  it("selects travel before fishing and fishing before local flavor deterministically", () => {
    const area: AreaDefinition = {
      ...getPlayableArea("mosslight_terrace"),
      portals: [
        {
          id: "portal",
          label: "Travel",
          x: 400,
          y: 400,
          radius: 60,
          destinationAreaId: "reedwake_crossing",
          destinationSpawnId: "reedwake_from_terrace",
          returnPortalId: "reedwake_to_terrace",
        },
      ],
      docks: [
        {
          id: "dock",
          label: "Fish",
          x: 400,
          y: 400,
          radius: 60,
          habitatId: "terrace_pond",
        },
      ],
      interactions: [
        { id: "inspect", kind: "inspect", label: "Inspect", x: 400, y: 400, radius: 60 },
      ],
    };
    expect(
      nearestWorldInteraction({ area, player: { x: 400, y: 400 }, flags: new Set() }),
    ).toMatchObject({ id: "portal", kind: "travel" });
    expect(
      nearestWorldInteraction({
        area: { ...area, portals: [] },
        player: { x: 400, y: 400 },
        flags: new Set(),
      }),
    ).toMatchObject({ id: "dock", kind: "fishing" });
  });
});

describe("deterministic ambient wildlife", () => {
  it("spawns deterministically and obeys normal and reduced-motion caps", () => {
    const area = getPlayableArea("reedwake_crossing");
    const first = createWildlifeStates({ area, day: 7, reducedMotion: false });
    const second = createWildlifeStates({ area, day: 7, reducedMotion: false });
    expect(first).toEqual(second);
    expect(first).toHaveLength(MAX_WILDLIFE_PER_AREA);
    expect(createWildlifeStates({ area, day: 7, reducedMotion: true })).toHaveLength(
      REDUCED_MOTION_WILDLIFE_CAP,
    );
    expect(WILDLIFE_FIXED_TICK_MS).toBe(100);
  });

  it("keeps reduced-motion rosters ecologically varied and rotates recipe priority fairly", () => {
    const area = getPlayableArea("siltglass_conservatory");
    const rosters = [1, 2, 3].map((day) =>
      createWildlifeStates({ area, day, reducedMotion: true }).map((state) => state.speciesId),
    );
    expect(rosters.every((roster) => new Set(roster).size === 2)).toBe(true);
    expect(new Set(rosters.flat())).toEqual(new Set(["glassbeetle", "dew_gecko", "glowmoth"]));
    expect(rosters.map((roster) => roster[0])).toEqual(["glassbeetle", "dew_gecko", "glowmoth"]);
  });

  it("assigns every species a distinct code-authored behavior identity", () => {
    expect(Object.keys(WILDLIFE_BEHAVIOR_BY_SPECIES)).toHaveLength(9);
    expect(new Set(Object.values(WILDLIFE_BEHAVIOR_BY_SPECIES)).size).toBe(9);
  });

  it("uses a fixed deterministic tick and removes flee bursts in reduced motion", () => {
    const area = getPlayableArea("mosslight_terrace");
    const states = createWildlifeStates({ area, day: 3, reducedMotion: false });
    const player = { x: states[0]?.x ?? 0, y: states[0]?.y ?? 0 };
    const normal = stepWildlife({ area, states, player, tick: 10, reducedMotion: false });
    const repeated = stepWildlife({ area, states, player, tick: 10, reducedMotion: false });
    expect(normal).toEqual(repeated);
    expect(normal[0]?.mode).toBe("flee");
    const reducedStates = createWildlifeStates({ area, day: 3, reducedMotion: true });
    const reduced = stepWildlife({
      area,
      states: reducedStates,
      player: { x: reducedStates[0]?.x ?? 0, y: reducedStates[0]?.y ?? 0 },
      tick: 10,
      reducedMotion: true,
    });
    expect(reduced.every((state) => state.mode !== "flee")).toBe(true);
  });

  it("sleeps off-camera wildlife without simulation decisions and resumes deterministically", () => {
    const area = getPlayableArea("reedwake_crossing");
    const states = createWildlifeStates({ area, day: 4, reducedMotion: false });
    const first = states[0];
    expect(first).toBeDefined();
    if (!first) return;
    const farBounds = {
      minX: first.x + WILDLIFE_SIMULATION_MARGIN + 20,
      maxX: first.x + WILDLIFE_SIMULATION_MARGIN + 120,
      minY: first.y + WILDLIFE_SIMULATION_MARGIN + 20,
      maxY: first.y + WILDLIFE_SIMULATION_MARGIN + 120,
    };
    const sleeping = stepWildlife({
      area,
      states: [first],
      player: { x: first.x, y: first.y },
      tick: 999,
      reducedMotion: false,
      simulationBounds: farBounds,
    });
    expect(sleeping[0]).toMatchObject({
      x: first.x,
      y: first.y,
      anchorIndex: first.anchorIndex,
      sleeping: true,
      mode: "sleep",
    });
    const stillSleeping = stepWildlife({
      area,
      states: sleeping,
      player: { x: first.x, y: first.y },
      tick: 1_000,
      reducedMotion: false,
      simulationBounds: farBounds,
    });
    expect(stillSleeping[0]).toBe(sleeping[0]);
    const nearBounds = {
      minX: first.x - 10,
      maxX: first.x + 10,
      minY: first.y - 10,
      maxY: first.y + 10,
    };
    const resumed = stepWildlife({
      area,
      states: stillSleeping,
      player: { x: 0, y: 0 },
      tick: 1_001,
      reducedMotion: false,
      simulationBounds: nearBounds,
    });
    const repeated = stepWildlife({
      area,
      states: stillSleeping,
      player: { x: 0, y: 0 },
      tick: 1_001,
      reducedMotion: false,
      simulationBounds: nearBounds,
    });
    expect(resumed).toEqual(repeated);
    expect(resumed[0]?.sleeping).toBe(false);
  });
});
