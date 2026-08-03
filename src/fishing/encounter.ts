import {
  BEHAVIOR_DEFINITIONS,
  FISH_CATALOG,
  MAX_CONTEXT_POOL_SIZE,
  MIN_CONTEXT_POOL_SIZE,
} from "./catalog";
import { deterministicShuffle, mixSeed, seededUnit } from "./rng";
import type {
  EncounterPhrase,
  EncounterSelection,
  FishSpecies,
  FishingContext,
  FishingTranscript,
  HarmonyFray,
  IntervalGrade,
  InvitationMotion,
  PhraseScore,
  TranscriptValidation,
  WeightedSpecies,
} from "./types";

export type ScoreRelativeIntervalsInput = {
  readonly difficulty: 0 | 1 | 2 | 3 | 4;
  readonly callIntervalsMs: readonly number[];
  readonly playerIntervalsMs: readonly number[];
  readonly toleranceMultiplier?: number;
};

export type ApplyPhraseScoreOptions = {
  /** Alignment is recorded for quality feedback, but the published score oracle is timing-only. */
  readonly alignmentPermille?: number;
  readonly frayMultiplier?: number;
  readonly frayGainMultiplier?: number;
  readonly frayRecoveryMultiplier?: number;
  readonly storyMode?: boolean;
};

export type TranscriptValidationOptions = {
  readonly toleranceMultiplier?: number;
  readonly frayMultiplier?: number;
  readonly frayGainMultiplier?: number;
  readonly frayRecoveryMultiplier?: number;
  readonly storyMode?: boolean;
};

export function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

export function normalizeWeights(
  entries: readonly { readonly species: FishSpecies; readonly weight: number }[],
): readonly WeightedSpecies[] {
  const safeWeights = entries.map((entry) => Math.max(0.000_001, entry.weight));
  const total = safeWeights.reduce((sum, weight) => sum + weight, 0);
  return entries.map((entry, index) => ({
    species: entry.species,
    weight: safeWeights[index],
    normalizedWeight: safeWeights[index] / total,
  }));
}

function contextWeight(species: FishSpecies, context: FishingContext): number {
  const weatherFactor = species.preferredWeather === context.weather ? 1.35 : 1;
  const tideFactor = species.preferredTide === context.tide ? 1.25 : 1;
  const gearFactor = context.gearTags.some((tag) => species.requestTags.includes(tag)) ? 1.15 : 1;
  return species.baseWeight * weatherFactor * tideFactor * gearFactor;
}

export function isSpeciesEligible(species: FishSpecies, context: FishingContext): boolean {
  return (
    species.areaId === context.areaId &&
    species.habitatIds.includes(context.habitatId) &&
    species.timeBand === context.timeBand &&
    species.minimumRestorationStage <= context.restorationStage
  );
}

export function compileContextPool(context: FishingContext): readonly WeightedSpecies[] {
  const eligible = FISH_CATALOG.filter((species) => isSpeciesEligible(species, context));
  if (eligible.length < MIN_CONTEXT_POOL_SIZE) {
    throw new RangeError(
      `Context ${context.areaId}/${context.habitatId}/${context.timeBand} has only ${eligible.length} eligible species`,
    );
  }
  const seed = `${context.areaId}:${context.habitatId}:${context.timeBand}:${context.day}`;
  const bounded = deterministicShuffle(eligible, seed).slice(0, MAX_CONTEXT_POOL_SIZE);
  return normalizeWeights(
    bounded.map((species) => ({ species, weight: contextWeight(species, context) })),
  );
}

export function applyInvitationWeights(
  pool: readonly WeightedSpecies[],
  invitation: InvitationMotion,
): readonly WeightedSpecies[] {
  return normalizeWeights(
    pool.map(({ species, weight }) => ({
      species,
      weight:
        weight *
        (0.8 + seededUnit(`${species.id}:invitation:${invitation}`) * 0.4) *
        (species.preferredInvitations.includes(invitation) ? 1.55 : 0.75),
    })),
  );
}

export function selectEncounter(input: {
  readonly context: FishingContext;
  readonly invitation: InvitationMotion;
  readonly seed: string | number;
}): EncounterSelection {
  const pool = applyInvitationWeights(compileContextPool(input.context), input.invitation);
  const roll = seededUnit(mixSeed(input.seed, `${input.context.day}:${input.invitation}`));
  let cursor = 0;
  for (const entry of pool) {
    cursor += entry.normalizedWeight;
    if (roll <= cursor) return { species: entry.species, pool, roll };
  }
  const fallback = pool[pool.length - 1];
  if (!fallback) throw new RangeError("Cannot select an encounter from an empty pool");
  return { species: fallback.species, pool, roll };
}

export function generateEncounterPhrase(
  species: FishSpecies,
  phraseIndex: number,
  seed: string | number,
): EncounterPhrase {
  if (!Number.isInteger(phraseIndex) || phraseIndex < 0 || phraseIndex >= species.phraseCap) {
    throw new RangeError(`Phrase index ${phraseIndex} is outside this species' phrase cap`);
  }
  const behavior = BEHAVIOR_DEFINITIONS[species.behaviorId];
  const patternIndex = Math.floor(
    seededUnit(mixSeed(seed, `${species.id}:phrase:${phraseIndex}`)) *
      behavior.intervalPatterns.length,
  );
  const pattern = behavior.intervalPatterns[patternIndex] ?? behavior.intervalPatterns[0];
  const tempoOffset = species.difficulty * 8;
  return {
    phraseIndex,
    beatIntervalsMs: pattern.map((interval) =>
      Math.max(species.minBeatIntervalMs, interval - tempoOffset),
    ),
    cue: behavior.cue,
    gatePath: behavior.gatePath,
  };
}

export function intervalsFromTimestamps(timestampsMs: readonly number[]): readonly number[] {
  return timestampsMs.slice(1).map((timestamp, index) => timestamp - timestampsMs[index]);
}

function gradeInterval(errorMs: number, toleranceMs: number): IntervalGrade {
  if (errorMs <= toleranceMs * 0.25) return "perfect";
  if (errorMs <= toleranceMs * 0.6) return "good";
  if (errorMs <= toleranceMs) return "close";
  return "miss";
}

const GRADE_POINTS: Readonly<Record<IntervalGrade, number>> = {
  perfect: 10,
  good: 8,
  close: 5,
  miss: 0,
};

const GRADE_ORDER: readonly IntervalGrade[] = ["perfect", "good", "close", "miss"];

export function scoreRelativeIntervals(input: ScoreRelativeIntervalsInput): PhraseScore {
  if (input.callIntervalsMs.length === 0) {
    throw new RangeError("A phrase must contain at least one scored interval");
  }
  const multiplier = clamp(input.toleranceMultiplier ?? 1, 0.25, 3);
  const toleranceMs = (240 - input.difficulty * 12) * multiplier;
  const grades = input.callIntervalsMs.map((callInterval, index) => {
    const playerInterval = input.playerIntervalsMs[index];
    if (playerInterval === undefined || !Number.isFinite(playerInterval) || playerInterval < 0) {
      return "miss";
    }
    return gradeInterval(Math.abs(playerInterval - callInterval), toleranceMs);
  });
  const points = grades.map((grade) => GRADE_POINTS[grade]);
  const meanPoints = points.reduce((sum, point) => sum + point, 0) / points.length;
  const rank = grades.reduce<IntervalGrade>(
    (worst, grade) => (GRADE_ORDER.indexOf(grade) > GRADE_ORDER.indexOf(worst) ? grade : worst),
    "perfect",
  );
  return {
    intervalGrades: grades,
    intervalPoints: points,
    meanPoints,
    rank,
    timingHarmonyGain: Math.round((40 * meanPoints) / 10),
  };
}

const FRAY_DELTAS: Readonly<Record<IntervalGrade, number>> = {
  perfect: -8,
  good: -4,
  close: 4,
  miss: 16,
};

export function applyPhraseScore(
  meters: HarmonyFray,
  score: PhraseScore,
  options: ApplyPhraseScoreOptions = {},
): HarmonyFray {
  const legacyFrayMultiplier = clamp(options.frayMultiplier ?? 1, 0, 3);
  const frayDelta = FRAY_DELTAS[score.rank];
  const frayMultiplier =
    frayDelta > 0
      ? options.storyMode
        ? 0
        : clamp(options.frayGainMultiplier ?? legacyFrayMultiplier, 0, 3)
      : clamp(options.frayRecoveryMultiplier ?? legacyFrayMultiplier, 0, 3);
  return {
    harmony: clamp(meters.harmony + score.timingHarmonyGain, 0, 100),
    fray: clamp(meters.fray + frayDelta * frayMultiplier, 0, 100),
  };
}

export function validateFishingTranscript(
  transcript: FishingTranscript,
  species: FishSpecies,
  seed: string | number,
  options: TranscriptValidationOptions = {},
): TranscriptValidation {
  const issues: string[] = [];
  if (
    !Number.isFinite(transcript.durationMs) ||
    transcript.durationMs < 1_000 ||
    transcript.durationMs > 120_000
  ) {
    issues.push("duration_out_of_bounds");
  }
  if (transcript.phrases.length > species.phraseCap) {
    issues.push("phrase_count_out_of_bounds");
  }
  if (transcript.reason === "missed_bite" && transcript.phrases.length !== 0) {
    issues.push("missed_bite_has_phrases");
  }

  let meters: HarmonyFray = { harmony: 0, fray: 0 };
  let qualityTotal = 0;
  let alignmentTotal = 0;
  let processedPhrases = 0;
  for (const [expectedIndex, phraseTranscript] of transcript.phrases.entries()) {
    if (meters.harmony >= 100 || (!options.storyMode && meters.fray >= 100)) {
      issues.push("phrases_after_terminal");
      continue;
    }
    if (phraseTranscript.phraseIndex !== expectedIndex) issues.push("phrase_index_out_of_sequence");
    if (
      !Number.isInteger(phraseTranscript.alignmentPermille) ||
      phraseTranscript.alignmentPermille < 0 ||
      phraseTranscript.alignmentPermille > 1_000
    ) {
      issues.push("alignment_out_of_bounds");
    }
    const phrase = generateEncounterPhrase(
      species,
      Math.min(expectedIndex, species.phraseCap - 1),
      seed,
    );
    if (
      phraseTranscript.tapIntervalsMs.length !== phrase.beatIntervalsMs.length ||
      phraseTranscript.tapIntervalsMs.some(
        (interval) => !Number.isInteger(interval) || interval < 80 || interval > 5_000,
      )
    ) {
      issues.push("tap_intervals_out_of_bounds");
    }
    const score = scoreRelativeIntervals({
      difficulty: species.difficulty,
      callIntervalsMs: phrase.beatIntervalsMs,
      playerIntervalsMs: phraseTranscript.tapIntervalsMs,
      toleranceMultiplier: options.toleranceMultiplier,
    });
    const safeAlignment = clamp(phraseTranscript.alignmentPermille, 0, 1_000);
    meters = applyPhraseScore(meters, score, {
      alignmentPermille: safeAlignment,
      frayMultiplier: options.frayMultiplier,
      frayGainMultiplier: options.frayGainMultiplier,
      frayRecoveryMultiplier: options.frayRecoveryMultiplier,
      storyMode: options.storyMode,
    });
    qualityTotal += score.meanPoints * 100 * (safeAlignment / 1_000);
    alignmentTotal += safeAlignment;
    processedPhrases += 1;
  }

  const storyCapLanding =
    Boolean(options.storyMode) && transcript.phrases.length >= species.phraseCap;
  const landed = meters.harmony >= 100 || storyCapLanding;
  const reasonIsConsistent =
    (transcript.reason === "harmony" && meters.harmony >= 100 && transcript.outcome === "landed") ||
    (transcript.reason === "fray" &&
      meters.fray >= 100 &&
      !landed &&
      transcript.outcome === "escaped") ||
    (transcript.reason === "phrase_cap" &&
      transcript.phrases.length === species.phraseCap &&
      ((Boolean(options.storyMode) && storyCapLanding && transcript.outcome === "landed") ||
        (!options.storyMode &&
          !landed &&
          meters.fray < 100 &&
          transcript.outcome === "escaped"))) ||
    (transcript.reason === "missed_bite" &&
      transcript.phrases.length === 0 &&
      transcript.outcome === "escaped") ||
    (transcript.reason === "let_go" &&
      !landed &&
      meters.fray < 100 &&
      transcript.outcome === "escaped");
  if (!reasonIsConsistent) issues.push("outcome_does_not_match_oracle");
  return {
    valid: issues.length === 0,
    issues,
    landed,
    meters,
    averageAlignmentPermille:
      processedPhrases === 0 ? 0 : Math.round(alignmentTotal / processedPhrases),
    qualityPermille: processedPhrases === 0 ? 0 : Math.round(qualityTotal / processedPhrases),
  };
}
