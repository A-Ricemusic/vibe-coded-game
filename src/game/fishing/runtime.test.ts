import { describe, expect, it } from "vitest";
import {
  ActiveDurationClock,
  alignmentTarget,
  cadenceLabel,
  fishingToneFrequency,
  gateVerticalPercent,
  readGamepadActions,
  resolveTranscriptReason,
  retryDelayMs,
  TimerBudget,
} from "./runtime";

describe("fishing runtime", () => {
  it("excludes pauses from the active transcript duration", () => {
    const clock = new ActiveDurationClock();
    clock.start(100);
    clock.pause(600);
    expect(clock.elapsed(5_000)).toBe(500);
    clock.resume(5_000);
    expect(clock.elapsed(5_750)).toBe(1_250);
  });

  it("restores a prior active duration without wall-clock inflation", () => {
    const clock = new ActiveDurationClock();
    clock.start(9_000, 2_400);
    expect(clock.elapsed(9_600)).toBe(3_000);
  });

  it("freezes a timer budget and resumes only the remainder", () => {
    const timer = new TimerBudget(4_500);
    timer.resume(1_000);
    expect(timer.pause(2_200)).toBe(3_300);
    expect(timer.remainingMs(20_000)).toBe(3_300);
    timer.resume(20_000);
    expect(timer.remainingMs(21_500)).toBe(1_800);
  });

  it("uses the specified bounded retry backoff", () => {
    expect([0, 1, 2, 3, 8].map(retryDelayMs)).toEqual([500, 1_500, 3_000, 5_000, 5_000]);
  });

  it("records story-mode cap landings distinctly from harmony landings", () => {
    expect(resolveTranscriptReason({ outcome: "landed", harmony: 92, escapeReason: "fray" })).toBe(
      "phrase_cap",
    );
    expect(resolveTranscriptReason({ outcome: "landed", harmony: 100, escapeReason: "fray" })).toBe(
      "harmony",
    );
    expect(
      resolveTranscriptReason({ outcome: "escaped", harmony: 0, escapeReason: "missed_bite" }),
    ).toBe("missed_bite");
  });

  it("derives a stable alignment target independent of UI state", () => {
    const first = alignmentTarget("seed", "fish_001", 2);
    expect(alignmentTarget("seed", "fish_001", 2)).toBe(first);
    expect(first).toBeGreaterThanOrEqual(22);
    expect(first).toBeLessThanOrEqual(78);
  });

  it("edge-detects gamepad buttons and applies a stick deadzone", () => {
    const previous = { axes: [0], buttons: [false, false, false, false, false, false] };
    const current = { axes: [-0.8], buttons: [true, false, false, false, true, false] };
    expect(readGamepadActions(current, previous)).toEqual({
      steer: -1,
      confirm: true,
      cancel: false,
      replay: false,
      pause: false,
      toggleAssist: true,
    });
    expect(readGamepadActions(current, current).confirm).toBe(false);
  });

  it("offers a non-audio cadence vocabulary", () => {
    expect([cadenceLabel(450), cadenceLabel(700), cadenceLabel(1_100)]).toEqual([
      "quick",
      "steady",
      "long",
    ]);
  });

  it("maps every authored gate path and audio token to deterministic sensory output", () => {
    const paths = ["arc", "pulse", "cross", "dive", "drift", "cover", "echo", "spiral"] as const;
    const verticals = paths.map(gateVerticalPercent);
    expect(new Set(verticals)).toHaveLength(paths.length);
    expect(verticals.every((value) => value >= 15 && value <= 55)).toBe(true);

    const arc = fishingToneFrequency("water.arc", 0);
    expect(fishingToneFrequency("water.arc", 0)).toBe(arc);
    expect(fishingToneFrequency("water.arc", 1)).not.toBe(arc);
    expect(fishingToneFrequency("water.spiral", 0)).not.toBe(arc);
    expect(arc).toBeGreaterThanOrEqual(260);
    expect(arc).toBeLessThanOrEqual(692);
  });
});
