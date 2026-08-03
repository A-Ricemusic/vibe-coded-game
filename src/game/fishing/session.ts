import type {
  Disposition,
  FishingAccessibilityPresetId,
  FishingTranscript,
  InvitationMotion,
  PhraseTranscript,
} from "../../fishing";

const SESSION_PREFIX = "mosslight.fishing-session.v1";
const MAX_ATTEMPT_ID_LENGTH = 80;
const MAX_SPECIES_ID_LENGTH = 128;
const MAX_TRANSCRIPT_DURATION_MS = 120_000;
const MAX_PHRASES = 7;
const MAX_INTERVALS_PER_PHRASE = 4;

function isIntegerInRange(value: unknown, minimum: number, maximum: number): value is number {
  return Number.isSafeInteger(value) && Number(value) >= minimum && Number(value) <= maximum;
}

export type ActiveFishingSession = {
  readonly version: 1;
  readonly mode: "active";
  readonly attemptId: string;
  readonly invitation: InvitationMotion;
  readonly speciesId: string;
  readonly seed: string | number;
  readonly biteDelayMs: number;
  readonly activeDurationMs: number;
  readonly rulesPresetId?: FishingAccessibilityPresetId;
  readonly phrases: readonly PhraseTranscript[];
};

export type CommittingFishingSession = {
  readonly version: 1;
  readonly mode: "committing";
  readonly attemptId: string;
  readonly invitation: InvitationMotion;
  readonly speciesId: string;
  readonly requestedDisposition: Disposition;
  readonly transcript: FishingTranscript;
};

export type FishingSession = ActiveFishingSession | CommittingFishingSession;

function isInvitation(value: unknown): value is InvitationMotion {
  return value === "still" || value === "twitch" || value === "drift" || value === "skim";
}

function isDisposition(value: unknown): value is Disposition {
  return (
    value === "keep" ||
    value === "release" ||
    value === "donate" ||
    value === "request" ||
    value === "photograph_release" ||
    value === "escaped"
  );
}

function isPreset(value: unknown): value is FishingAccessibilityPresetId {
  return value === "story" || value === "gentle" || value === "natural" || value === "brisk";
}

function isPhrase(value: unknown): value is PhraseTranscript {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    isIntegerInRange(entry.phraseIndex, 0, MAX_PHRASES - 1) &&
    Array.isArray(entry.tapIntervalsMs) &&
    entry.tapIntervalsMs.length >= 1 &&
    entry.tapIntervalsMs.length <= MAX_INTERVALS_PER_PHRASE &&
    entry.tapIntervalsMs.every((interval) => isIntegerInRange(interval, 40, 5_000)) &&
    isIntegerInRange(entry.alignmentPermille, 0, 1_000)
  );
}

function hasOrderedPhrases(value: unknown): value is readonly PhraseTranscript[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_PHRASES &&
    value.every((phrase, index) => isPhrase(phrase) && phrase.phraseIndex === index)
  );
}

function isTranscript(value: unknown): value is FishingTranscript {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    isIntegerInRange(entry.durationMs, 1_000, MAX_TRANSCRIPT_DURATION_MS) &&
    (entry.outcome === "landed" || entry.outcome === "escaped") &&
    (entry.reason === "harmony" ||
      entry.reason === "fray" ||
      entry.reason === "phrase_cap" ||
      entry.reason === "missed_bite" ||
      entry.reason === "let_go") &&
    hasOrderedPhrases(entry.phrases)
  );
}

export function parseFishingSession(value: string | null): FishingSession | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== "object" || parsed === null) return null;
    const entry = parsed as Record<string, unknown>;
    if (
      entry.version !== 1 ||
      typeof entry.attemptId !== "string" ||
      entry.attemptId.length < 1 ||
      entry.attemptId.length > MAX_ATTEMPT_ID_LENGTH ||
      typeof entry.speciesId !== "string" ||
      entry.speciesId.length < 1 ||
      entry.speciesId.length > MAX_SPECIES_ID_LENGTH ||
      !isInvitation(entry.invitation)
    ) {
      return null;
    }
    if (
      entry.mode === "active" &&
      ((typeof entry.seed === "string" && entry.seed.length > 0 && entry.seed.length <= 128) ||
        (typeof entry.seed === "number" && Number.isFinite(entry.seed))) &&
      isIntegerInRange(entry.biteDelayMs, 0, 60_000) &&
      isIntegerInRange(entry.activeDurationMs, 0, MAX_TRANSCRIPT_DURATION_MS) &&
      (entry.rulesPresetId === undefined || isPreset(entry.rulesPresetId)) &&
      hasOrderedPhrases(entry.phrases)
    ) {
      return parsed as ActiveFishingSession;
    }
    if (
      entry.mode === "committing" &&
      isDisposition(entry.requestedDisposition) &&
      isTranscript(entry.transcript)
    ) {
      return parsed as CommittingFishingSession;
    }
  } catch {
    return null;
  }
  return null;
}

function sessionKey(playerKey: string) {
  return `${SESSION_PREFIX}:${playerKey}`;
}

export function loadFishingSession(storage: Storage, playerKey: string) {
  return parseFishingSession(storage.getItem(sessionKey(playerKey)));
}

export function saveFishingSession(storage: Storage, playerKey: string, session: FishingSession) {
  storage.setItem(sessionKey(playerKey), JSON.stringify(session));
}

export function clearFishingSession(storage: Storage, playerKey: string) {
  storage.removeItem(sessionKey(playerKey));
}
