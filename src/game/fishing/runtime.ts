import type { EncounterPhrase, FishingTranscript } from "../../fishing";

export const RETRY_BACKOFF_MS = [500, 1_500, 3_000, 5_000] as const;
export const SLOW_OPERATION_MS = 8_000;

export function retryDelayMs(attempt: number) {
  const index = Math.max(0, Math.min(RETRY_BACKOFF_MS.length - 1, attempt));
  return RETRY_BACKOFF_MS[index] ?? RETRY_BACKOFF_MS[RETRY_BACKOFF_MS.length - 1];
}

export function resolveTranscriptReason(input: {
  readonly outcome: FishingTranscript["outcome"];
  readonly harmony: number;
  readonly escapeReason: FishingTranscript["reason"];
}): FishingTranscript["reason"] {
  if (input.outcome === "escaped") return input.escapeReason;
  return input.harmony >= 100 ? "harmony" : "phrase_cap";
}

/** Tracks only foreground, unpaused encounter time using a monotonic caller clock. */
export class ActiveDurationClock {
  private accumulatedMs = 0;
  private runningSince: number | null = null;
  private started = false;

  start(now: number, restoredElapsedMs = 0) {
    this.accumulatedMs = Math.max(0, restoredElapsedMs);
    this.runningSince = now;
    this.started = true;
  }

  pause(now: number) {
    if (!this.started || this.runningSince === null) return;
    this.accumulatedMs += Math.max(0, now - this.runningSince);
    this.runningSince = null;
  }

  resume(now: number) {
    if (!this.started || this.runningSince !== null) return;
    this.runningSince = now;
  }

  elapsed(now: number) {
    if (!this.started) return 0;
    const current = this.runningSince === null ? 0 : Math.max(0, now - this.runningSince);
    return Math.round(this.accumulatedMs + current);
  }

  reset() {
    this.accumulatedMs = 0;
    this.runningSince = null;
    this.started = false;
  }
}

/** A pause-aware countdown budget; React owns the actual timeout handle. */
export class TimerBudget {
  private remaining: number;
  private runningSince: number | null = null;

  constructor(durationMs: number) {
    this.remaining = Math.max(0, durationMs);
  }

  resume(now: number) {
    if (this.runningSince === null && this.remaining > 0) this.runningSince = now;
    return this.remaining;
  }

  pause(now: number) {
    if (this.runningSince === null) return this.remaining;
    this.remaining = Math.max(0, this.remaining - Math.max(0, now - this.runningSince));
    this.runningSince = null;
    return this.remaining;
  }

  expire() {
    this.remaining = 0;
    this.runningSince = null;
  }

  remainingMs(now: number) {
    if (this.runningSince === null) return this.remaining;
    return Math.max(0, this.remaining - Math.max(0, now - this.runningSince));
  }
}

function hashText(value: string) {
  let hash = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return hash >>> 0;
}

export function alignmentTarget(seed: string | number, speciesId: string, phraseIndex: number) {
  return 22 + (hashText(`${seed}:${speciesId}:${phraseIndex}`) % 57);
}

const GATE_VERTICAL_PERCENT: Readonly<Record<EncounterPhrase["gatePath"], number>> = {
  arc: 24,
  pulse: 35,
  cross: 48,
  dive: 15,
  drift: 30,
  cover: 20,
  echo: 42,
  spiral: 55,
};

export function gateVerticalPercent(gatePath: EncounterPhrase["gatePath"]) {
  return GATE_VERTICAL_PERCENT[gatePath];
}

/** Maps authored audio tokens to stable Web Audio pitches without loading external assets. */
export function fishingToneFrequency(audioToken: string, beatIndex = 0) {
  return 260 + (hashText(`${audioToken}:${beatIndex}`) % 25) * 18;
}

export type GamepadSnapshot = {
  readonly axes: readonly number[];
  readonly buttons: readonly boolean[];
};

export type GamepadActions = {
  readonly steer: -1 | 0 | 1;
  readonly confirm: boolean;
  readonly cancel: boolean;
  readonly replay: boolean;
  readonly pause: boolean;
  readonly toggleAssist: boolean;
};

function pressed(current: GamepadSnapshot, previous: GamepadSnapshot | null, index: number) {
  return current.buttons[index] === true && previous?.buttons[index] !== true;
}

export function readGamepadActions(
  current: GamepadSnapshot,
  previous: GamepadSnapshot | null,
): GamepadActions {
  const horizontal = current.axes[0] ?? 0;
  return {
    steer: horizontal < -0.35 ? -1 : horizontal > 0.35 ? 1 : 0,
    confirm: pressed(current, previous, 0),
    cancel: pressed(current, previous, 1),
    replay: pressed(current, previous, 2),
    pause: pressed(current, previous, 9),
    toggleAssist: pressed(current, previous, 4) || pressed(current, previous, 5),
  };
}

export function cadenceLabel(intervalMs: number) {
  if (intervalMs < 600) return "quick";
  if (intervalMs < 900) return "steady";
  return "long";
}
