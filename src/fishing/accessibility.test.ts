import { describe, expect, it } from "vitest";
import {
  FISHING_ACCESSIBILITY_PRESETS,
  FISHING_ACCESSIBILITY_PRESET_IDS,
  advanceEncounterClock,
  resolveFishingAccessibility,
  transformEncounterDuration,
} from "./index";

describe("fishing accessibility settings", () => {
  it("publishes the exact four planned tolerance multipliers", () => {
    expect(FISHING_ACCESSIBILITY_PRESET_IDS).toEqual(["story", "gentle", "natural", "brisk"]);
    expect(
      Object.fromEntries(
        FISHING_ACCESSIBILITY_PRESET_IDS.map((id) => [
          id,
          FISHING_ACCESSIBILITY_PRESETS[id].toleranceMultiplier,
        ]),
      ),
    ).toEqual({ story: 1.8, gentle: 1.4, natural: 1, brisk: 0.85 });
  });

  it("maps replay, steering, Fray, and encounter speed without changing rewards", () => {
    expect(FISHING_ACCESSIBILITY_PRESETS.story).toMatchObject({
      displayName: "Story Current",
      callReplay: true,
      steeringAssist: "strong",
      frayCanEndCatch: false,
      frayGainMultiplier: 0,
      encounterSpeed: 0.75,
    });
    expect(FISHING_ACCESSIBILITY_PRESETS.gentle).toMatchObject({
      displayName: "Gentle Current",
      steeringAssist: "light",
      frayGainMultiplier: 0.65,
      frayRecoveryMultiplier: 1.35,
      encounterSpeed: 0.9,
    });
    expect(FISHING_ACCESSIBILITY_PRESETS.natural).toMatchObject({
      displayName: "Natural Current",
      steeringAssist: "none",
      encounterSpeed: 1,
    });
    expect(FISHING_ACCESSIBILITY_PRESETS.brisk).toMatchObject({
      displayName: "Brisk Current",
      steeringAssist: "none",
      frayGainMultiplier: 1.25,
      encounterSpeed: 1,
    });
  });

  it("supports independent replay, auto-steer, auto-echo, one-button, and speed assists", () => {
    expect(
      resolveFishingAccessibility("natural", {
        callReplay: true,
        autoSteer: true,
        autoEcho: true,
        oneButtonControls: true,
        encounterSpeed: 0.5,
        infiniteInvitationWindow: true,
      }),
    ).toMatchObject({
      presetId: "natural",
      toleranceMultiplier: 1,
      callReplay: true,
      autoSteer: true,
      autoEcho: true,
      oneButtonControls: true,
      encounterSpeed: 0.5,
      infiniteInvitationWindow: true,
    });
    expect(resolveFishingAccessibility("gentle", { encounterSpeed: 0.1 }).encounterSpeed).toBe(0.5);
    expect(resolveFishingAccessibility("gentle", { encounterSpeed: 2 }).encounterSpeed).toBe(1);
    expect(transformEncounterDuration(1_000, { encounterSpeed: 0.5 })).toBe(2_000);
  });

  it.each([30, 60, 120])("advances the same timed phase using %i Hz deltas", (framesPerSecond) => {
    const durationMs = 3_700;
    const nominalDeltaMs = 1_000 / framesPerSecond;
    let elapsedMs = 0;
    let simulatedMs = 0;
    while (simulatedMs < durationMs) {
      const deltaMs = Math.min(nominalDeltaMs, durationMs - simulatedMs);
      const result = advanceEncounterClock({ elapsedMs, deltaMs, durationMs, paused: false });
      elapsedMs = result.elapsedMs;
      simulatedMs += deltaMs;
    }
    expect(elapsedMs).toBeCloseTo(durationMs, 8);
    expect(
      advanceEncounterClock({ elapsedMs, deltaMs: nominalDeltaMs, durationMs, paused: false }),
    ).toEqual({ elapsedMs: durationMs, complete: true });
    expect(
      advanceEncounterClock({ elapsedMs: 500, deltaMs: 1_000, durationMs, paused: true }),
    ).toEqual({ elapsedMs: 500, complete: false });
  });
});
