import { describe, expect, it } from "vitest";
import { CAST_RANGES, clampPercent, cycleChoice } from "./uiRules";

describe("fishing UI rules", () => {
  it("cycles choices in both directions without leaving the list", () => {
    expect(cycleChoice(CAST_RANGES, "near", -1)).toBe("far");
    expect(cycleChoice(CAST_RANGES, "far", 1)).toBe("near");
    expect(cycleChoice(CAST_RANGES, "mid", 1)).toBe("far");
  });

  it("keeps observable meters in their percentage bounds", () => {
    expect(clampPercent(-4)).toBe(0);
    expect(clampPercent(49.6)).toBe(50);
    expect(clampPercent(112)).toBe(100);
  });
});
