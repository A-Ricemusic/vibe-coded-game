import type {
  FishingAccessibilityOverrides,
  FishingAccessibilityPresetId,
  FishingAccessibilitySettings,
} from "./types";

export const MIN_ENCOUNTER_SPEED = 0.5;
export const MAX_ENCOUNTER_SPEED = 1;

export const FISHING_ACCESSIBILITY_PRESETS: Readonly<
  Record<FishingAccessibilityPresetId, FishingAccessibilitySettings>
> = {
  story: {
    presetId: "story",
    displayName: "Story Current",
    toleranceMultiplier: 1.8,
    frayGainMultiplier: 0,
    frayRecoveryMultiplier: 1,
    frayCanEndCatch: false,
    steeringAssist: "strong",
    callReplay: true,
    autoSteer: false,
    autoEcho: false,
    oneButtonControls: false,
    encounterSpeed: 0.75,
    infiniteInvitationWindow: true,
  },
  gentle: {
    presetId: "gentle",
    displayName: "Gentle Current",
    toleranceMultiplier: 1.4,
    frayGainMultiplier: 0.65,
    frayRecoveryMultiplier: 1.35,
    frayCanEndCatch: true,
    steeringAssist: "light",
    callReplay: false,
    autoSteer: false,
    autoEcho: false,
    oneButtonControls: false,
    encounterSpeed: 0.9,
    infiniteInvitationWindow: false,
  },
  natural: {
    presetId: "natural",
    displayName: "Natural Current",
    toleranceMultiplier: 1,
    frayGainMultiplier: 1,
    frayRecoveryMultiplier: 1,
    frayCanEndCatch: true,
    steeringAssist: "none",
    callReplay: false,
    autoSteer: false,
    autoEcho: false,
    oneButtonControls: false,
    encounterSpeed: 1,
    infiniteInvitationWindow: false,
  },
  brisk: {
    presetId: "brisk",
    displayName: "Brisk Current",
    toleranceMultiplier: 0.85,
    frayGainMultiplier: 1.25,
    frayRecoveryMultiplier: 0.8,
    frayCanEndCatch: true,
    steeringAssist: "none",
    callReplay: false,
    autoSteer: false,
    autoEcho: false,
    oneButtonControls: false,
    encounterSpeed: 1,
    infiniteInvitationWindow: false,
  },
};

function clampEncounterSpeed(speed: number): number {
  if (!Number.isFinite(speed)) return FISHING_ACCESSIBILITY_PRESETS.natural.encounterSpeed;
  return Math.max(MIN_ENCOUNTER_SPEED, Math.min(MAX_ENCOUNTER_SPEED, speed));
}

export function resolveFishingAccessibility(
  presetId: FishingAccessibilityPresetId,
  overrides: FishingAccessibilityOverrides = {},
): FishingAccessibilitySettings {
  const preset = FISHING_ACCESSIBILITY_PRESETS[presetId];
  return {
    ...preset,
    ...overrides,
    encounterSpeed: clampEncounterSpeed(overrides.encounterSpeed ?? preset.encounterSpeed),
  };
}

export function transformEncounterDuration(
  authoredDurationMs: number,
  settings: Pick<FishingAccessibilitySettings, "encounterSpeed">,
): number {
  if (!Number.isFinite(authoredDurationMs) || authoredDurationMs < 0) {
    throw new RangeError("Authored duration must be a finite non-negative number");
  }
  return Math.round(authoredDurationMs / clampEncounterSpeed(settings.encounterSpeed));
}

export function advanceEncounterClock(input: {
  readonly elapsedMs: number;
  readonly deltaMs: number;
  readonly durationMs: number;
  readonly paused: boolean;
}): { readonly elapsedMs: number; readonly complete: boolean } {
  if (
    !Number.isFinite(input.elapsedMs) ||
    !Number.isFinite(input.deltaMs) ||
    !Number.isFinite(input.durationMs) ||
    input.elapsedMs < 0 ||
    input.deltaMs < 0 ||
    input.durationMs < 0
  ) {
    throw new RangeError("Encounter clock values must be finite and non-negative");
  }
  const elapsedMs = input.paused
    ? Math.min(input.elapsedMs, input.durationMs)
    : Math.min(input.elapsedMs + input.deltaMs, input.durationMs);
  return { elapsedMs, complete: elapsedMs >= input.durationMs };
}
