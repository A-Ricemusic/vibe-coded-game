import { describe, expect, it } from "vitest";
import { advanceDay, clampPlayerPosition, movePlayer, WORLD_BOUNDS } from "./gameRules";

describe("clampPlayerPosition", () => {
  it("rounds coordinates and keeps the player inside the terrace", () => {
    expect(clampPlayerPosition({ x: -10.4, y: 999.8, facing: "left" })).toEqual({
      x: 48,
      y: 848,
      facing: "left",
    });
  });
});

describe("movePlayer", () => {
  it.each([
    [{ horizontal: 0, vertical: -1 }, "up", 500, 450],
    [{ horizontal: 0, vertical: 1 }, "down", 500, 550],
    [{ horizontal: -1, vertical: 0 }, "left", 450, 500],
    [{ horizontal: 1, vertical: 0 }, "right", 550, 500],
  ] as const)("moves in each cardinal direction", (input, facing, expectedX, expectedY) => {
    expect(movePlayer({ x: 500, y: 500, facing: "down" }, input, 50)).toEqual({
      x: expectedX,
      y: expectedY,
      facing,
    });
  });

  it("normalizes diagonal movement so it is not faster", () => {
    const moved = movePlayer(
      { x: 200, y: 200, facing: "down" },
      { horizontal: 1, vertical: -1 },
      50,
    );

    expect(Math.hypot(moved.x - 200, moved.y - 200)).toBeCloseTo(50);
    expect(moved.facing).toBe("up");
  });

  it("keeps an idle player unchanged", () => {
    const position = { x: 200, y: 200, facing: "left" as const };
    expect(movePlayer(position, { horizontal: 0, vertical: 0 }, 50)).toBe(position);
    expect(movePlayer(position, { horizontal: Number.NaN, vertical: 1 }, 50)).toBe(position);
    expect(movePlayer(position, { horizontal: 1, vertical: 0 }, Number.POSITIVE_INFINITY)).toBe(
      position,
    );
  });

  it("stops at every world boundary", () => {
    const origin = { x: 200, y: 200, facing: "down" as const };

    expect(movePlayer(origin, { horizontal: -1, vertical: 0 }, 10_000).x).toBe(WORLD_BOUNDS.minX);
    expect(movePlayer(origin, { horizontal: 1, vertical: 0 }, 10_000).x).toBe(WORLD_BOUNDS.maxX);
    expect(movePlayer(origin, { horizontal: 0, vertical: -1 }, 10_000).y).toBe(WORLD_BOUNDS.minY);
    expect(movePlayer(origin, { horizontal: 0, vertical: 1 }, 10_000).y).toBe(WORLD_BOUNDS.maxY);
  });
});

describe("advanceDay", () => {
  it("grows only watered crops and resets daily state", () => {
    const next = advanceDay({
      day: 3,
      stamina: 1,
      plots: [
        { plotId: 0, cropId: "mistleaf", stage: 1, wateredToday: true },
        { plotId: 1, cropId: "emberroot", stage: 1, wateredToday: false },
        { plotId: 2, stage: 0, wateredToday: true },
      ],
    });

    expect(next.day).toBe(4);
    expect(next.stamina).toBe(10);
    expect(next.plots).toEqual([
      { plotId: 0, cropId: "mistleaf", stage: 2, wateredToday: false },
      { plotId: 1, cropId: "emberroot", stage: 1, wateredToday: false },
      { plotId: 2, stage: 0, wateredToday: false },
    ]);
  });

  it("does not mutate the current save snapshot", () => {
    const plots = [{ plotId: 0, cropId: "mistleaf", stage: 0, wateredToday: true }];
    advanceDay({ day: 1, stamina: 0, plots });
    expect(plots[0]).toEqual({
      plotId: 0,
      cropId: "mistleaf",
      stage: 0,
      wateredToday: true,
    });
  });
});
