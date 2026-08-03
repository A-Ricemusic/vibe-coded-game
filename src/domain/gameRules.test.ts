import { describe, expect, it } from "vitest";
import { advanceDay, clampPlayerPosition } from "./gameRules";

describe("clampPlayerPosition", () => {
  it("rounds coordinates and keeps the player inside the terrace", () => {
    expect(clampPlayerPosition({ x: -10.4, y: 999.8, facing: "left" })).toEqual({
      x: 48,
      y: 848,
      facing: "left",
    });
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
