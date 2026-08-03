import { ConvexError, v } from "convex/values";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import {
  FISHING_CONTENT_VERSION,
  FISH_CATALOG,
  HABITAT_IDS,
  applyPhraseScore,
  clamp,
  generateEncounterPhrase,
  getFishSpecies,
  resolveFishingAccessibility,
  scoreRelativeIntervals,
  selectEncounter,
} from "../src/fishing";
import type {
  AreaId,
  FishSpecies,
  FishingContext,
  FishingTranscript,
  HarmonyFray,
  HabitatId,
  RarityId,
  WeightedSpecies,
} from "../src/fishing";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import {
  assistPresetValidator,
  fishRarityValidator,
  fishingAttemptStatusValidator,
  fishingCompletionValidator,
  fishingEncounterDefinitionValidator,
  fishingTranscriptValidator,
  invitationValidator,
  requestedDispositionValidator,
  reservationStateValidator,
  tideValidator,
  timeBandValidator,
  weatherValidator,
} from "./model/validators";

type EncounterDefinition = {
  readonly contentVersion: number;
  readonly rarity: RarityId;
  readonly difficulty: 0 | 1 | 2 | 3 | 4;
  readonly phraseCap: 5 | 6 | 7;
  readonly sizeMinimumCm: number;
  readonly sizeMaximumCm: number;
  readonly releaseFavor: number;
  readonly phraseIntervalsMs: number[][];
};

const MAX_PLAYER_KEY_LENGTH = 128;
const MAX_ATTEMPT_ID_LENGTH = 80;
const ATTEMPT_ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;
const ATTEMPT_LIFETIME_MS = 30 * 60 * 1_000;
const CLOSED_RETENTION_MS = 7 * 24 * 60 * 60 * 1_000;
const MAX_TRANSCRIPT_DURATION_MS = 120_000;
const MAX_PHRASES = 7;
const MAX_INTERVALS_PER_PHRASE = 4;
const MIN_INTERVAL_MS = 40;
const MAX_INTERVAL_MS = 5_000;
const DEFAULT_BAIT_QUANTITY = 20;
const MAX_RECENT_SPECIES = 5;
const MAX_FAVOR = 1_000;
const MAX_WONDER_PITY = 11;
const CLEANUP_BATCH_MAX = 50;

const HABITAT_AREAS: Record<HabitatId, AreaId> = {
  terrace_pond: "mosslight_terrace",
  beacon_rill: "mosslight_terrace",
  reed_channels: "reedwake_crossing",
  open_crossing: "reedwake_crossing",
  siltglass_pools: "siltglass_conservatory",
  copperrun: "copperrain_steps",
  gloam_pools: "gloamcap_hollows",
  aerie_cisterns: "ternwind_aerie",
  saltmirror_flats: "saltmirror_expanse",
  freshwater_lens: "saltmirror_expanse",
  rootwell: "lanternroot_deep",
  halo_basin: "halo_reach",
};

const ROD_TAGS: Readonly<Record<string, readonly string[]>> = {
  reed_frame: ["shallow"],
  rainwood_frame: ["shallow", "rain"],
  glassroot_frame: ["shallow", "deep"],
  halo_frame: ["shallow", "deep", "wonder"],
};
const LINE_TAGS: Readonly<Record<string, readonly string[]>> = {
  soft_braid: ["calm"],
  bright_braid: ["bright"],
  deep_braid: ["deep"],
  wind_braid: ["wind"],
};
const LURE_TAGS: Readonly<Record<string, readonly string[]>> = {
  plain_lure: [],
  reed_charm: ["reeds"],
  tide_charm: ["tide"],
};
const DEFAULT_OWNED_GEAR = ["reed_frame", "soft_braid", "plain_lure"] as const;

const startFishingResultValidator = v.object({
  attemptId: v.string(),
  speciesId: v.string(),
  seed: v.string(),
  contentVersion: v.number(),
  biteDelayMs: v.number(),
  difficulty: v.number(),
  rarity: fishRarityValidator,
  phraseCap: v.number(),
  status: fishingAttemptStatusValidator,
  expiresAt: v.number(),
  reservationState: v.optional(reservationStateValidator),
});

const completeFishingResultValidator = v.object({
  attemptId: v.string(),
  speciesId: v.string(),
  rarity: fishRarityValidator,
  ...fishingCompletionValidator.fields,
  status: v.literal("completed"),
});

const abandonAttemptResultValidator = v.object({
  attemptId: v.string(),
  status: fishingAttemptStatusValidator,
  reservationState: v.optional(reservationStateValidator),
});

const collectionSummaryValidator = v.object({
  catalogSpecies: v.number(),
  discoveredSpecies: v.number(),
  totalCaught: v.number(),
  totalReleased: v.number(),
  totalEscaped: v.number(),
  wonderPhotographed: v.number(),
  keptQuantity: v.number(),
});

const profileResultValidator = v.object({
  rodFrameId: v.string(),
  lineId: v.string(),
  lureId: v.string(),
  assistPreset: assistPresetValidator,
  ownedGearIds: v.array(v.string()),
  baitItemId: v.string(),
  baitQuantity: v.number(),
  encounterOrdinal: v.number(),
  timeBand: timeBandValidator,
  weather: weatherValidator,
  tide: tideValidator,
  catalogVersion: v.number(),
});

const progressResultValidator = v.object({
  habitatId: v.string(),
  favor: v.number(),
  commonMissStreak: v.number(),
  unusualMissStreak: v.number(),
  rareMissStreak: v.number(),
  wonderMissStreak: v.number(),
  wonderPity: v.number(),
  recentSpeciesIds: v.array(v.string()),
  restorationStage: v.number(),
});

const recoveryAttemptValidator = v.object({
  attemptId: v.string(),
  habitatId: v.string(),
  invitation: invitationValidator,
  speciesId: v.string(),
  seed: v.string(),
  contentVersion: v.number(),
  biteDelayMs: v.number(),
  difficulty: v.number(),
  rarity: fishRarityValidator,
  phraseCap: v.number(),
  status: fishingAttemptStatusValidator,
  startedAt: v.number(),
  expiresAt: v.number(),
  reservationState: v.optional(reservationStateValidator),
  completion: v.optional(fishingCompletionValidator),
});

const getContextResultValidator = v.object({
  day: v.number(),
  profile: profileResultValidator,
  habitat: progressResultValidator,
  collection: collectionSummaryValidator,
  activeAttempt: v.union(recoveryAttemptValidator, v.null()),
  recentAttempt: v.union(recoveryAttemptValidator, v.null()),
});

const journalEntryValidator = v.object({
  speciesId: v.string(),
  caughtCount: v.number(),
  releasedCount: v.number(),
  escapedCount: v.number(),
  largestLengthCm: v.number(),
  firstCaughtDay: v.optional(v.number()),
  clueMask: v.number(),
  photographed: v.boolean(),
});

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

function validatePlayerKey(playerKey: string) {
  if (playerKey.trim().length === 0 || playerKey.length > MAX_PLAYER_KEY_LENGTH) {
    fail("INVALID_PLAYER_KEY", "Invalid player key");
  }
}

function validateAttemptId(attemptId: string) {
  if (attemptId.length > MAX_ATTEMPT_ID_LENGTH || !ATTEMPT_ID_PATTERN.test(attemptId)) {
    fail("INVALID_ATTEMPT_ID", "Attempt ID must be 8-80 URL-safe characters");
  }
}

function isHabitatId(value: string): value is HabitatId {
  return HABITAT_IDS.some((habitatId) => habitatId === value);
}

function validatePositiveInteger(value: number, code: string, field: string) {
  if (!Number.isSafeInteger(value) || value < 1) fail(code, `${field} must be a positive integer`);
}

function validateTranscriptBounds(transcript: FishingTranscript) {
  if (
    !Number.isSafeInteger(transcript.durationMs) ||
    transcript.durationMs < 1_000 ||
    transcript.durationMs > MAX_TRANSCRIPT_DURATION_MS
  ) {
    fail("INVALID_TRANSCRIPT", "Transcript duration is outside the allowed range");
  }
  if (transcript.phrases.length > MAX_PHRASES) {
    fail("INVALID_TRANSCRIPT", "Transcript contains too many phrases");
  }
  for (const [expectedIndex, phrase] of transcript.phrases.entries()) {
    if (!Number.isSafeInteger(phrase.phraseIndex) || phrase.phraseIndex !== expectedIndex) {
      fail("INVALID_TRANSCRIPT", "Transcript phrases must be contiguous and ordered");
    }
    if (
      phrase.tapIntervalsMs.length < 1 ||
      phrase.tapIntervalsMs.length > MAX_INTERVALS_PER_PHRASE
    ) {
      fail("INVALID_TRANSCRIPT", "Each transcript phrase must contain 1-4 intervals");
    }
    for (const intervalMs of phrase.tapIntervalsMs) {
      if (
        !Number.isSafeInteger(intervalMs) ||
        intervalMs < MIN_INTERVAL_MS ||
        intervalMs > MAX_INTERVAL_MS
      ) {
        fail("INVALID_TRANSCRIPT", "Transcript intervals are outside the allowed range");
      }
    }
    if (
      !Number.isSafeInteger(phrase.alignmentPermille) ||
      phrase.alignmentPermille < 0 ||
      phrase.alignmentPermille > 1_000
    ) {
      fail("INVALID_TRANSCRIPT", "Transcript alignment must be an integer from 0 to 1000");
    }
  }
}

function snapshotDefinition(species: FishSpecies, seed: string): EncounterDefinition {
  return {
    contentVersion: species.contentVersion,
    rarity: species.rarity,
    difficulty: species.difficulty,
    phraseCap: species.phraseCap,
    sizeMinimumCm: species.sizeBandCm[0],
    sizeMaximumCm: species.sizeBandCm[1],
    releaseFavor: species.releaseFavor,
    phraseIntervalsMs: Array.from({ length: species.phraseCap }, (_, phraseIndex) => [
      ...generateEncounterPhrase(species, phraseIndex, seed).beatIntervalsMs,
    ]),
  };
}

function isDifficulty(value: number): value is 0 | 1 | 2 | 3 | 4 {
  return Number.isInteger(value) && value >= 0 && value <= 4;
}

function isPhraseCap(value: number): value is 5 | 6 | 7 {
  return value === 5 || value === 6 || value === 7;
}

function definitionForAttempt(attempt: Doc<"fishingAttempts">): EncounterDefinition {
  const snapshot = attempt.definitionSnapshot;
  if (snapshot) {
    const structurallyValid =
      snapshot.contentVersion === attempt.contentVersion &&
      snapshot.rarity === attempt.rarity &&
      snapshot.difficulty === attempt.difficulty &&
      snapshot.phraseCap === attempt.phraseCap &&
      isDifficulty(snapshot.difficulty) &&
      isPhraseCap(snapshot.phraseCap) &&
      Number.isFinite(snapshot.sizeMinimumCm) &&
      Number.isFinite(snapshot.sizeMaximumCm) &&
      snapshot.sizeMinimumCm > 0 &&
      snapshot.sizeMaximumCm >= snapshot.sizeMinimumCm &&
      Number.isFinite(snapshot.releaseFavor) &&
      snapshot.releaseFavor >= 0 &&
      snapshot.phraseIntervalsMs.length === snapshot.phraseCap &&
      snapshot.phraseIntervalsMs.every(
        (phrase) =>
          phrase.length >= 1 &&
          phrase.length <= MAX_INTERVALS_PER_PHRASE &&
          phrase.every(
            (interval) =>
              Number.isSafeInteger(interval) &&
              interval >= MIN_INTERVAL_MS &&
              interval <= MAX_INTERVAL_MS,
          ),
      );
    if (
      !structurallyValid ||
      !isDifficulty(snapshot.difficulty) ||
      !isPhraseCap(snapshot.phraseCap)
    ) {
      fail("CORRUPT_DEFINITION", "Pinned fishing definition is inconsistent with its attempt");
    }
    return {
      ...snapshot,
      difficulty: snapshot.difficulty,
      phraseCap: snapshot.phraseCap,
    };
  }

  // Migration compatibility for attempts created before snapshots were introduced.
  const current = getFishSpecies(attempt.speciesId);
  if (!current || current.contentVersion !== attempt.contentVersion) {
    fail("CONTENT_UNAVAILABLE", "Legacy attempt has no matching versioned fishing definition");
  }
  return snapshotDefinition(current, attempt.seed);
}

function validatePinnedTranscript(
  transcript: FishingTranscript,
  definition: EncounterDefinition,
  options: {
    readonly storyMode: boolean;
    readonly toleranceMultiplier: number;
    readonly frayGainMultiplier: number;
    readonly frayRecoveryMultiplier: number;
  },
) {
  const issues: string[] = [];
  if (
    !Number.isFinite(transcript.durationMs) ||
    transcript.durationMs < 1_000 ||
    transcript.durationMs > MAX_TRANSCRIPT_DURATION_MS
  ) {
    issues.push("duration_out_of_bounds");
  }
  if (transcript.phrases.length > definition.phraseCap) {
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
    if (phraseTranscript.phraseIndex !== expectedIndex) {
      issues.push("phrase_index_out_of_sequence");
    }
    if (
      !Number.isInteger(phraseTranscript.alignmentPermille) ||
      phraseTranscript.alignmentPermille < 0 ||
      phraseTranscript.alignmentPermille > 1_000
    ) {
      issues.push("alignment_out_of_bounds");
    }
    const callIntervalsMs = definition.phraseIntervalsMs[expectedIndex];
    if (
      !callIntervalsMs ||
      phraseTranscript.tapIntervalsMs.length !== callIntervalsMs.length ||
      phraseTranscript.tapIntervalsMs.some(
        (interval) => !Number.isInteger(interval) || interval < 80 || interval > MAX_INTERVAL_MS,
      )
    ) {
      issues.push("tap_intervals_out_of_bounds");
    }
    if (!callIntervalsMs) continue;
    const score = scoreRelativeIntervals({
      difficulty: definition.difficulty,
      callIntervalsMs,
      playerIntervalsMs: phraseTranscript.tapIntervalsMs,
      toleranceMultiplier: options.toleranceMultiplier,
    });
    const safeAlignment = clamp(phraseTranscript.alignmentPermille, 0, 1_000);
    meters = applyPhraseScore(meters, score, {
      alignmentPermille: safeAlignment,
      frayGainMultiplier: options.frayGainMultiplier,
      frayRecoveryMultiplier: options.frayRecoveryMultiplier,
      storyMode: options.storyMode,
    });
    qualityTotal += score.meanPoints * 100 * (safeAlignment / 1_000);
    alignmentTotal += safeAlignment;
    processedPhrases += 1;
  }

  const storyCapLanding = options.storyMode && transcript.phrases.length >= definition.phraseCap;
  const landed = meters.harmony >= 100 || storyCapLanding;
  const reasonIsConsistent =
    (transcript.reason === "harmony" && meters.harmony >= 100 && transcript.outcome === "landed") ||
    (transcript.reason === "fray" &&
      meters.fray >= 100 &&
      !landed &&
      transcript.outcome === "escaped") ||
    (transcript.reason === "phrase_cap" &&
      transcript.phrases.length === definition.phraseCap &&
      ((options.storyMode && storyCapLanding && transcript.outcome === "landed") ||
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
    qualityPermille: processedPhrases === 0 ? 0 : Math.round(qualityTotal / processedPhrases),
    averageAlignmentPermille:
      processedPhrases === 0 ? 0 : Math.round(alignmentTotal / processedPhrases),
  };
}

function hashSeed(source: string) {
  let hash = 2_166_136_261;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function seedForEncounter(input: {
  playerKey: string;
  encounterOrdinal: number;
  habitatId: HabitatId;
  day: number;
  serverNonce: string;
}) {
  return hashSeed(
    `${input.playerKey}:server-slot:${input.encounterOrdinal}:${input.habitatId}:${input.day}:${input.serverNonce}`,
  );
}

function deterministicUnit(seed: string, salt: string) {
  return Number.parseInt(hashSeed(`${seed}:${salt}`), 16) / 0xffff_ffff;
}

async function requireSave(ctx: Pick<QueryCtx, "db"> | Pick<MutationCtx, "db">, playerKey: string) {
  const save = await ctx.db
    .query("gameSaves")
    .withIndex("by_player_key", (q) => q.eq("playerKey", playerKey))
    .unique();
  if (!save) fail("SAVE_NOT_FOUND", "Save not found");
  return save;
}

function defaultProfile(saveId: Doc<"gameSaves">["_id"], now: number) {
  return {
    saveId,
    rodFrameId: "reed_frame",
    lineId: "soft_braid",
    lureId: "plain_lure",
    assistPreset: "natural" as const,
    ownedGearIds: [...DEFAULT_OWNED_GEAR],
    baitItemId: "pond_bait",
    baitQuantity: DEFAULT_BAIT_QUANTITY,
    encounterOrdinal: 0,
    timeBand: "day" as const,
    weather: "clear" as const,
    tide: "low" as const,
    catalogVersion: FISHING_CONTENT_VERSION,
    updatedAt: now,
  };
}

function defaultProgress(saveId: Doc<"gameSaves">["_id"], habitatId: HabitatId, now: number) {
  return {
    saveId,
    habitatId,
    favor: 0,
    commonMissStreak: 0,
    unusualMissStreak: 0,
    rareMissStreak: 0,
    wonderMissStreak: 0,
    wonderPity: 0,
    recentSpeciesIds: [] as string[],
    restorationStage: 0,
    updatedAt: now,
  };
}

async function getProfile(
  ctx: Pick<QueryCtx, "db"> | Pick<MutationCtx, "db">,
  saveId: Doc<"gameSaves">["_id"],
) {
  return await ctx.db
    .query("fishingProfiles")
    .withIndex("by_save_id", (q) => q.eq("saveId", saveId))
    .unique();
}

async function ensureProfile(ctx: MutationCtx, saveId: Doc<"gameSaves">["_id"], now: number) {
  const existing = await getProfile(ctx, saveId);
  if (existing) return existing;
  const id = await ctx.db.insert("fishingProfiles", defaultProfile(saveId, now));
  const created = await ctx.db.get("fishingProfiles", id);
  if (!created) fail("PROFILE_CREATE_FAILED", "Fishing profile could not be created");
  return created;
}

async function getProgress(
  ctx: Pick<QueryCtx, "db"> | Pick<MutationCtx, "db">,
  saveId: Doc<"gameSaves">["_id"],
  habitatId: HabitatId,
) {
  return await ctx.db
    .query("habitatFishingProgress")
    .withIndex("by_save_id_and_habitat_id", (q) =>
      q.eq("saveId", saveId).eq("habitatId", habitatId),
    )
    .unique();
}

async function ensureProgress(
  ctx: MutationCtx,
  saveId: Doc<"gameSaves">["_id"],
  habitatId: HabitatId,
  now: number,
) {
  const existing = await getProgress(ctx, saveId, habitatId);
  if (existing) return existing;
  const id = await ctx.db.insert("habitatFishingProgress", defaultProgress(saveId, habitatId, now));
  const created = await ctx.db.get("habitatFishingProgress", id);
  if (!created) fail("PROGRESS_CREATE_FAILED", "Habitat fishing progress could not be created");
  return created;
}

function profileResult(profile: Doc<"fishingProfiles"> | ReturnType<typeof defaultProfile>) {
  return {
    rodFrameId: profile.rodFrameId,
    lineId: profile.lineId,
    lureId: profile.lureId,
    assistPreset: profile.assistPreset,
    ownedGearIds: profile.ownedGearIds,
    baitItemId: profile.baitItemId,
    baitQuantity: profile.baitQuantity,
    encounterOrdinal: profile.encounterOrdinal,
    timeBand: profile.timeBand,
    weather: profile.weather,
    tide: profile.tide,
    catalogVersion: profile.catalogVersion,
  };
}

function progressResult(
  progress: Doc<"habitatFishingProgress"> | ReturnType<typeof defaultProgress>,
) {
  return {
    habitatId: progress.habitatId,
    favor: progress.favor,
    commonMissStreak: progress.commonMissStreak,
    unusualMissStreak: progress.unusualMissStreak,
    rareMissStreak: progress.rareMissStreak,
    wonderMissStreak: progress.wonderMissStreak,
    wonderPity: progress.wonderPity,
    recentSpeciesIds: progress.recentSpeciesIds,
    restorationStage: progress.restorationStage,
  };
}

function recoveryResult(attempt: Doc<"fishingAttempts">) {
  return {
    attemptId: attempt.attemptId,
    habitatId: attempt.habitatId,
    invitation: attempt.invitation,
    speciesId: attempt.speciesId,
    seed: attempt.seed,
    contentVersion: attempt.contentVersion,
    biteDelayMs: attempt.biteDelayMs,
    difficulty: attempt.difficulty,
    rarity: attempt.rarity,
    phraseCap: attempt.phraseCap,
    status: attempt.status,
    startedAt: attempt.startedAt,
    expiresAt: attempt.expiresAt,
    reservationState: attempt.reservationState,
    completion: attempt.completion,
  };
}

function startResult(attempt: Doc<"fishingAttempts">) {
  return {
    attemptId: attempt.attemptId,
    speciesId: attempt.speciesId,
    seed: attempt.seed,
    contentVersion: attempt.contentVersion,
    biteDelayMs: attempt.biteDelayMs,
    difficulty: attempt.difficulty,
    rarity: attempt.rarity,
    phraseCap: attempt.phraseCap,
    status: attempt.status,
    expiresAt: attempt.expiresAt,
    reservationState: attempt.reservationState,
  };
}

function completeResult(attempt: Doc<"fishingAttempts">) {
  if (!attempt.completion) fail("CORRUPT_ATTEMPT", "Completed attempt has no canonical result");
  return {
    attemptId: attempt.attemptId,
    speciesId: attempt.speciesId,
    rarity: attempt.rarity,
    ...attempt.completion,
    status: "completed" as const,
  };
}

function qualityBand(qualityPermille: number) {
  if (qualityPermille >= 850) return "record" as const;
  if (qualityPermille >= 650) return "fine" as const;
  return "standard" as const;
}

function nextClueMask(current: number) {
  return current >= 7 ? 7 : (current << 1) | 1;
}

function canonicalDisposition(input: {
  landed: boolean;
  rarity: RarityId;
  requested: "keep" | "release" | "donate" | "request" | "photograph_release" | "escaped";
}) {
  if (!input.landed) return "escaped" as const;
  if (input.rarity === "wonder") return "photograph_release" as const;
  if (input.requested === "escaped") {
    fail("INVALID_DISPOSITION", "A landed fish cannot be completed as escaped");
  }
  if (input.requested === "photograph_release") {
    fail("INVALID_DISPOSITION", "Photograph and release is reserved for Wonder fish");
  }
  if (input.requested === "donate" || input.requested === "request") {
    fail("DISPOSITION_UNAVAILABLE", "That disposition has no active target in this context");
  }
  return input.requested;
}

function validateEquippedGear(profile: Doc<"fishingProfiles">) {
  const equipped = [profile.rodFrameId, profile.lineId, profile.lureId];
  if (equipped.some((gearId) => !profile.ownedGearIds.includes(gearId))) {
    fail("GEAR_NOT_OWNED", "Equipped fishing gear is not owned by this save");
  }
  if (!ROD_TAGS[profile.rodFrameId] || !LINE_TAGS[profile.lineId] || !LURE_TAGS[profile.lureId]) {
    fail("INVALID_GEAR", "Equipped fishing gear is unknown");
  }
  if (profile.lineId === "deep_braid" && profile.rodFrameId === "reed_frame") {
    fail("INCOMPATIBLE_GEAR", "Deep braid requires a reinforced rod frame");
  }
}

function gearTags(profile: Doc<"fishingProfiles">) {
  return [
    ...(ROD_TAGS[profile.rodFrameId] ?? []),
    ...(LINE_TAGS[profile.lineId] ?? []),
    ...(LURE_TAGS[profile.lureId] ?? []),
  ];
}

function chooseWeighted(entries: readonly WeightedSpecies[], seed: string): FishSpecies {
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  const roll = deterministicUnit(seed, "recent-window") * total;
  let cursor = 0;
  for (const entry of entries) {
    cursor += entry.weight;
    if (roll <= cursor) return entry.species;
  }
  const last = entries[entries.length - 1];
  if (!last) fail("NO_ELIGIBLE_FISH", "No fish are eligible in this context");
  return last.species;
}

function chooseSpecies(input: {
  selection: ReturnType<typeof selectEncounter>;
  progress: Doc<"habitatFishingProgress">;
  seed: string;
}) {
  const wonderEntries = input.selection.pool.filter((entry) => entry.species.rarity === "wonder");
  if (input.progress.wonderPity >= MAX_WONDER_PITY && wonderEntries.length > 0) {
    return {
      species: chooseWeighted(wonderEntries, `${input.seed}:pity`),
      wonderEligible: true,
    };
  }
  const freshEntries = input.selection.pool.filter(
    (entry) => !input.progress.recentSpeciesIds.includes(entry.species.id),
  );
  const candidates = freshEntries.length >= 6 ? freshEntries : input.selection.pool;
  return {
    species: candidates.some((entry) => entry.species.id === input.selection.species.id)
      ? input.selection.species
      : chooseWeighted(candidates, input.seed),
    wonderEligible: wonderEntries.length > 0,
  };
}

async function restoreReservation(ctx: MutationCtx, attempt: Doc<"fishingAttempts">, now: number) {
  if (attempt.reservationState !== "reserved") return attempt.reservationState;
  const profile = await getProfile(ctx, attempt.saveId);
  if (profile) {
    await ctx.db.patch(profile._id, {
      baitQuantity: profile.baitQuantity + (attempt.reservationQuantity ?? 0),
      updatedAt: now,
    });
  }
  await ctx.db.patch(attempt._id, { reservationState: "restored", updatedAt: now });
  return "restored" as const;
}

async function closeExpiredAttempt(ctx: MutationCtx, attempt: Doc<"fishingAttempts">, now: number) {
  const reservationState = await restoreReservation(ctx, attempt, now);
  await ctx.db.patch(attempt._id, {
    status: "abandoned",
    reservationState,
    updatedAt: now,
    deleteAfter: now + CLOSED_RETENTION_MS,
  });
}

async function findOpenAttempts(
  ctx: Pick<QueryCtx, "db"> | Pick<MutationCtx, "db">,
  saveId: Doc<"gameSaves">["_id"],
) {
  return await ctx.db
    .query("fishingAttempts")
    .withIndex("by_save_id_and_status", (q) => q.eq("saveId", saveId).eq("status", "open"))
    // The pre-index implementation could create one row per habitat (12 maximum).
    .take(16);
}

async function collectionSummary(
  ctx: Pick<QueryCtx, "db"> | Pick<MutationCtx, "db">,
  saveId: Doc<"gameSaves">["_id"],
) {
  const stats = await ctx.db
    .query("fishingCollectionStats")
    .withIndex("by_save_id", (q) => q.eq("saveId", saveId))
    .unique();
  return {
    catalogSpecies: FISH_CATALOG.length,
    discoveredSpecies: stats?.discoveredSpecies ?? 0,
    totalCaught: stats?.totalCaught ?? 0,
    totalReleased: stats?.totalReleased ?? 0,
    totalEscaped: stats?.totalEscaped ?? 0,
    wonderPhotographed: stats?.wonderPhotographed ?? 0,
    keptQuantity: stats?.keptQuantity ?? 0,
  };
}

export const startFishing = mutation({
  args: {
    playerKey: v.string(),
    attemptId: v.string(),
    day: v.number(),
    habitatId: v.string(),
    invitation: invitationValidator,
  },
  returns: startFishingResultValidator,
  handler: async (ctx, args) => {
    validatePlayerKey(args.playerKey);
    validateAttemptId(args.attemptId);
    validatePositiveInteger(args.day, "INVALID_DAY", "Day");
    if (!isHabitatId(args.habitatId)) fail("INVALID_HABITAT", "Unknown fishing habitat");

    const save = await requireSave(ctx, args.playerKey);
    if (save.day !== args.day) fail("STALE_DAY", "Fishing day does not match the current save");
    const currentAreaId = save.currentAreaId ?? "mosslight_terrace";
    if (HABITAT_AREAS[args.habitatId] !== currentAreaId) {
      fail("HABITAT_NOT_IN_CURRENT_AREA", "Fishing habitat does not belong to the current area");
    }

    const now = Date.now();
    const existing = await ctx.db
      .query("fishingAttempts")
      .withIndex("by_save_id_and_attempt_id", (q) =>
        q.eq("saveId", save._id).eq("attemptId", args.attemptId),
      )
      .unique();
    if (existing) {
      if (
        existing.day !== args.day ||
        existing.habitatId !== args.habitatId ||
        existing.invitation !== args.invitation
      ) {
        fail("ATTEMPT_ID_CONFLICT", "Attempt ID is already bound to different cast parameters");
      }
      if (existing.status === "open" && existing.expiresAt <= now) {
        await closeExpiredAttempt(ctx, existing, now);
        const closed = await ctx.db.get("fishingAttempts", existing._id);
        if (!closed) fail("ATTEMPT_NOT_FOUND", "Fishing attempt disappeared during recovery");
        return startResult(closed);
      }
      return startResult(existing);
    }

    const openAttempts = await findOpenAttempts(ctx, save._id);
    for (const openAttempt of openAttempts) {
      // Reservation restoration is intentionally serial so legacy duplicate rows cannot lose bait.
      // oxlint-disable-next-line no-await-in-loop
      if (openAttempt.expiresAt <= now) await closeExpiredAttempt(ctx, openAttempt, now);
    }
    const stillOpen = openAttempts.filter((attempt) => attempt.expiresAt > now);
    if (stillOpen.length > 0) {
      fail("OPEN_ATTEMPT_EXISTS", "Finish or abandon the open fishing attempt first");
    }

    const profile = await ensureProfile(ctx, save._id, now);
    validateEquippedGear(profile);
    if (!Number.isSafeInteger(profile.baitQuantity) || profile.baitQuantity < 1) {
      fail("BAIT_UNAVAILABLE", "No compatible fishing bait is available");
    }
    const progress = await ensureProgress(ctx, save._id, args.habitatId, now);
    let species: FishSpecies;
    let seed: string;
    let poolSpeciesIds: readonly string[];
    let wonderEligible: boolean;

    const queued =
      progress.queuedDay === args.day &&
      progress.queuedContentVersion === FISHING_CONTENT_VERSION &&
      progress.queuedSeed &&
      progress.queuedSpeciesId
        ? getFishSpecies(progress.queuedSpeciesId)
        : undefined;
    if (queued && queued.contentVersion === progress.queuedContentVersion) {
      species = queued;
      seed = progress.queuedSeed ?? fail("CORRUPT_QUEUE", "Queued encounter has no seed");
      poolSpeciesIds = [queued.id];
      wonderEligible = progress.queuedWonderEligible ?? queued.rarity === "wonder";
    } else {
      const encounterOrdinal = profile.encounterOrdinal + 1;
      const nonceId = await ctx.db.insert("fishingEncounterNonces", {
        saveId: save._id,
        createdAt: now,
      });
      seed = seedForEncounter({
        playerKey: args.playerKey,
        encounterOrdinal,
        habitatId: args.habitatId,
        day: args.day,
        serverNonce: nonceId,
      });
      await ctx.db.delete("fishingEncounterNonces", nonceId);
      const context: FishingContext = {
        areaId: HABITAT_AREAS[args.habitatId],
        habitatId: args.habitatId,
        timeBand: profile.timeBand,
        weather: profile.weather,
        tide: profile.tide,
        restorationStage:
          progress.restorationStage === 1 ||
          progress.restorationStage === 2 ||
          progress.restorationStage === 3
            ? progress.restorationStage
            : 0,
        day: args.day,
        gearTags: gearTags(profile),
      };
      let selection: ReturnType<typeof selectEncounter>;
      try {
        selection = selectEncounter({ context, invitation: args.invitation, seed });
      } catch (error: unknown) {
        fail(
          "NO_ELIGIBLE_FISH",
          error instanceof Error ? error.message : "No fish are eligible in this context",
        );
      }
      const chosen = chooseSpecies({ selection, progress, seed });
      species = chosen.species;
      wonderEligible = chosen.wonderEligible;
      poolSpeciesIds = selection.pool.map((entry) => entry.species.id);
      await ctx.db.patch(profile._id, { encounterOrdinal, updatedAt: now });
      await ctx.db.patch(progress._id, {
        queuedSpeciesId: species.id,
        queuedSeed: seed,
        queuedContentVersion: species.contentVersion,
        queuedDay: args.day,
        queuedWonderEligible: wonderEligible,
        updatedAt: now,
      });
    }

    await ctx.db.patch(profile._id, { baitQuantity: profile.baitQuantity - 1, updatedAt: now });
    const rowId = await ctx.db.insert("fishingAttempts", {
      saveId: save._id,
      playerKey: args.playerKey,
      attemptId: args.attemptId,
      habitatId: args.habitatId,
      day: args.day,
      invitation: args.invitation,
      speciesId: species.id,
      seed,
      contentVersion: species.contentVersion,
      biteDelayMs: 900 + Math.floor(deterministicUnit(seed, "bite") * 1_600),
      difficulty: species.difficulty,
      rarity: species.rarity,
      phraseCap: species.phraseCap,
      assistPreset: profile.assistPreset,
      definitionSnapshot: snapshotDefinition(species, seed),
      poolSpeciesIds: [...poolSpeciesIds],
      wonderEligible,
      encounterOrdinal: profile.encounterOrdinal + (queued ? 0 : 1),
      reservationItemId: profile.baitItemId,
      reservationQuantity: 1,
      reservationState: "reserved",
      status: "open",
      startedAt: now,
      expiresAt: now + ATTEMPT_LIFETIME_MS,
      updatedAt: now,
    });
    const attempt = await ctx.db.get("fishingAttempts", rowId);
    if (!attempt) fail("ATTEMPT_CREATE_FAILED", "Fishing attempt could not be created");
    return startResult(attempt);
  },
});

export const completeFishing = mutation({
  args: {
    playerKey: v.string(),
    attemptId: v.string(),
    transcript: fishingTranscriptValidator,
    requestedDisposition: requestedDispositionValidator,
  },
  returns: completeFishingResultValidator,
  handler: async (ctx, args) => {
    validatePlayerKey(args.playerKey);
    validateAttemptId(args.attemptId);
    const save = await requireSave(ctx, args.playerKey);
    const attempt = await ctx.db
      .query("fishingAttempts")
      .withIndex("by_save_id_and_attempt_id", (q) =>
        q.eq("saveId", save._id).eq("attemptId", args.attemptId),
      )
      .unique();
    if (!attempt) fail("ATTEMPT_NOT_FOUND", "Fishing attempt not found");
    if (attempt.status === "completed") return completeResult(attempt);
    if (attempt.status === "abandoned") fail("ATTEMPT_CLOSED", "Fishing attempt was abandoned");
    const now = Date.now();
    if (now >= attempt.expiresAt) {
      fail("ATTEMPT_EXPIRED", "Fishing attempt expired; recover or recast to restore its bait");
    }
    validateTranscriptBounds(args.transcript);

    const definition = definitionForAttempt(attempt);
    const completionProfile = await ensureProfile(ctx, save._id, now);
    if (attempt.reservationState && attempt.reservationState !== "reserved") {
      fail("INVALID_RESERVATION", "Fishing attempt no longer owns its reserved bait");
    }
    const pinnedPreset = attempt.assistPreset ?? completionProfile.assistPreset;
    const presetId = pinnedPreset === "standard" ? "natural" : pinnedPreset;
    const accessibility = resolveFishingAccessibility(presetId);
    const validation = validatePinnedTranscript(args.transcript, definition, {
      storyMode: presetId === "story",
      toleranceMultiplier: accessibility.toleranceMultiplier,
      frayGainMultiplier: accessibility.frayGainMultiplier,
      frayRecoveryMultiplier: accessibility.frayRecoveryMultiplier,
    });
    if (!validation.valid) {
      fail("INVALID_TRANSCRIPT", validation.issues.join("; ") || "Transcript is invalid");
    }
    const disposition = canonicalDisposition({
      landed: validation.landed,
      rarity: definition.rarity,
      requested: args.requestedDisposition,
    });
    const caught = validation.landed;
    const band = qualityBand(validation.qualityPermille);
    const minimumLength = definition.sizeMinimumCm;
    const maximumLength = definition.sizeMaximumCm;
    const lengthCm = caught
      ? Math.round(
          (minimumLength +
            (maximumLength - minimumLength) * deterministicUnit(attempt.seed, "length")) *
            10,
        ) / 10
      : 0;
    const released = disposition === "release" || disposition === "photograph_release";
    const favorGranted = released ? definition.releaseFavor : 0;
    const gentleLetGo = args.transcript.reason === "let_go";

    const discovery = await ctx.db
      .query("fishingDiscoveries")
      .withIndex("by_save_id_and_species_id", (q) =>
        q.eq("saveId", save._id).eq("speciesId", attempt.speciesId),
      )
      .unique();
    const previousClueMask = discovery?.clueMask ?? 0;
    const updatedClueMask = gentleLetGo ? previousClueMask : nextClueMask(previousClueMask);
    const clueRevealed = updatedClueMask !== previousClueMask;
    if (discovery) {
      await ctx.db.patch(discovery._id, {
        caughtCount: discovery.caughtCount + (caught ? 1 : 0),
        releasedCount: discovery.releasedCount + (released ? 1 : 0),
        escapedCount: discovery.escapedCount + (!caught && !gentleLetGo ? 1 : 0),
        largestLengthCm: Math.max(discovery.largestLengthCm, lengthCm),
        clueMask: updatedClueMask,
        photographed: discovery.photographed || disposition === "photograph_release",
        ...(caught && discovery.firstCaughtDay === undefined
          ? { firstCaughtDay: attempt.day }
          : {}),
      });
    } else if (!gentleLetGo) {
      await ctx.db.insert("fishingDiscoveries", {
        saveId: save._id,
        speciesId: attempt.speciesId,
        caughtCount: caught ? 1 : 0,
        releasedCount: released ? 1 : 0,
        escapedCount: caught ? 0 : 1,
        largestLengthCm: lengthCm,
        ...(caught ? { firstCaughtDay: attempt.day } : {}),
        clueMask: updatedClueMask,
        photographed: disposition === "photograph_release",
      });
    }

    if (disposition === "keep") {
      const stack = await ctx.db
        .query("inventoryStacks")
        .withIndex("by_save_id_and_species_id_and_quality_band", (q) =>
          q.eq("saveId", save._id).eq("speciesId", attempt.speciesId).eq("qualityBand", band),
        )
        .unique();
      if (stack) {
        await ctx.db.patch(stack._id, {
          quantity: stack.quantity + 1,
          bestLengthCm: Math.max(stack.bestLengthCm, lengthCm),
        });
      } else {
        await ctx.db.insert("inventoryStacks", {
          saveId: save._id,
          speciesId: attempt.speciesId,
          qualityBand: band,
          quantity: 1,
          bestLengthCm: lengthCm,
        });
      }
    }

    const stats = await ctx.db
      .query("fishingCollectionStats")
      .withIndex("by_save_id", (q) => q.eq("saveId", save._id))
      .unique();
    const statsDelta = {
      discoveredSpecies: discovery || gentleLetGo ? 0 : 1,
      totalCaught: caught ? 1 : 0,
      totalReleased: released ? 1 : 0,
      totalEscaped: !caught && !gentleLetGo ? 1 : 0,
      wonderPhotographed: disposition === "photograph_release" && !discovery?.photographed ? 1 : 0,
      keptQuantity: disposition === "keep" ? 1 : 0,
    };
    if (stats) {
      await ctx.db.patch(stats._id, {
        discoveredSpecies: stats.discoveredSpecies + statsDelta.discoveredSpecies,
        totalCaught: stats.totalCaught + statsDelta.totalCaught,
        totalReleased: stats.totalReleased + statsDelta.totalReleased,
        totalEscaped: stats.totalEscaped + statsDelta.totalEscaped,
        wonderPhotographed: stats.wonderPhotographed + statsDelta.wonderPhotographed,
        keptQuantity: stats.keptQuantity + statsDelta.keptQuantity,
      });
    } else if (!gentleLetGo) {
      await ctx.db.insert("fishingCollectionStats", { saveId: save._id, ...statsDelta });
    }

    if (!isHabitatId(attempt.habitatId)) {
      fail("INVALID_HABITAT", "Fishing attempt references an unknown habitat");
    }
    const progress = await ensureProgress(ctx, save._id, attempt.habitatId, now);
    const missField = `${definition.rarity}MissStreak` as
      | "commonMissStreak"
      | "unusualMissStreak"
      | "rareMissStreak"
      | "wonderMissStreak";
    const progressPatch = gentleLetGo
      ? { updatedAt: now }
      : {
          favor: Math.min(MAX_FAVOR, progress.favor + favorGranted),
          [missField]: caught ? 0 : progress[missField] + 1,
          wonderPity:
            definition.rarity === "wonder"
              ? 0
              : attempt.wonderEligible
                ? Math.min(MAX_WONDER_PITY, progress.wonderPity + 1)
                : progress.wonderPity,
          recentSpeciesIds: [
            attempt.speciesId,
            ...progress.recentSpeciesIds.filter((id) => id !== attempt.speciesId),
          ].slice(0, MAX_RECENT_SPECIES),
          queuedSpeciesId: undefined,
          queuedSeed: undefined,
          queuedContentVersion: undefined,
          queuedDay: undefined,
          queuedWonderEligible: undefined,
          updatedAt: now,
        };
    await ctx.db.patch(progress._id, progressPatch);

    let reservationState: Doc<"fishingAttempts">["reservationState"] = attempt.reservationState;
    if (gentleLetGo) {
      reservationState = await restoreReservation(ctx, attempt, now);
    } else if (attempt.reservationState === "reserved") {
      reservationState = "consumed";
    }

    const completion = {
      disposition,
      caught,
      harmony: validation.meters.harmony,
      fray: validation.meters.fray,
      qualityPermille: validation.qualityPermille,
      lengthCm,
      qualityBand: band,
      inventoryQuantity: disposition === "keep" ? 1 : 0,
      favorGranted,
      clueRevealed,
    };
    await ctx.db.patch(attempt._id, {
      status: "completed",
      reservationState,
      transcript: args.transcript,
      completion,
      updatedAt: now,
      deleteAfter: now + CLOSED_RETENTION_MS,
    });
    return {
      attemptId: attempt.attemptId,
      speciesId: attempt.speciesId,
      rarity: definition.rarity,
      ...completion,
      status: "completed" as const,
    };
  },
});

export const abandonAttempt = mutation({
  args: { playerKey: v.string(), attemptId: v.string() },
  returns: abandonAttemptResultValidator,
  handler: async (ctx, args) => {
    validatePlayerKey(args.playerKey);
    validateAttemptId(args.attemptId);
    const save = await requireSave(ctx, args.playerKey);
    const attempt = await ctx.db
      .query("fishingAttempts")
      .withIndex("by_save_id_and_attempt_id", (q) =>
        q.eq("saveId", save._id).eq("attemptId", args.attemptId),
      )
      .unique();
    if (!attempt) fail("ATTEMPT_NOT_FOUND", "Fishing attempt not found");
    if (attempt.status === "open") {
      const now = Date.now();
      const reservationState = await restoreReservation(ctx, attempt, now);
      await ctx.db.patch(attempt._id, {
        status: "abandoned",
        reservationState,
        updatedAt: now,
        deleteAfter: now + CLOSED_RETENTION_MS,
      });
      return { attemptId: attempt.attemptId, status: "abandoned" as const, reservationState };
    }
    return {
      attemptId: attempt.attemptId,
      status: attempt.status,
      reservationState: attempt.reservationState,
    };
  },
});

export const recoverOpenAttempt = mutation({
  args: { playerKey: v.string() },
  returns: v.union(recoveryAttemptValidator, v.null()),
  handler: async (ctx, args) => {
    validatePlayerKey(args.playerKey);
    const save = await requireSave(ctx, args.playerKey);
    const openAttempts = await findOpenAttempts(ctx, save._id);
    const now = Date.now();
    const liveAttempts = openAttempts.filter((attempt) => attempt.expiresAt > now);
    const survivor = liveAttempts[liveAttempts.length - 1];
    for (const attempt of openAttempts) {
      if (!survivor || attempt._id !== survivor._id) {
        // Legacy per-habitat attempts are reconciled serially to restore every reservation.
        // oxlint-disable-next-line no-await-in-loop
        await closeExpiredAttempt(ctx, attempt, now);
      }
    }
    return survivor ? recoveryResult(survivor) : null;
  },
});

export const getContext = query({
  args: { playerKey: v.string(), habitatId: v.string() },
  returns: getContextResultValidator,
  handler: async (ctx, args) => {
    validatePlayerKey(args.playerKey);
    if (!isHabitatId(args.habitatId)) fail("INVALID_HABITAT", "Unknown fishing habitat");
    const save = await requireSave(ctx, args.playerKey);
    const profile = (await getProfile(ctx, save._id)) ?? defaultProfile(save._id, save.updatedAt);
    const progress =
      (await getProgress(ctx, save._id, args.habitatId)) ??
      defaultProgress(save._id, args.habitatId, save.updatedAt);
    const activeAttempts = await findOpenAttempts(ctx, save._id);
    const recentRows = await ctx.db
      .query("fishingAttempts")
      .withIndex("by_save_id_and_updated_at", (q) => q.eq("saveId", save._id))
      .order("desc")
      .take(1);
    return {
      day: save.day,
      profile: profileResult(profile),
      habitat: progressResult(progress),
      collection: await collectionSummary(ctx, save._id),
      activeAttempt:
        activeAttempts.length > 0
          ? recoveryResult(activeAttempts[activeAttempts.length - 1])
          : null,
      recentAttempt: recentRows[0] ? recoveryResult(recentRows[0]) : null,
    };
  },
});

export const getCollectionSummary = query({
  args: { playerKey: v.string() },
  returns: collectionSummaryValidator,
  handler: async (ctx, args) => {
    validatePlayerKey(args.playerKey);
    const save = await requireSave(ctx, args.playerKey);
    return await collectionSummary(ctx, save._id);
  },
});

export const getActiveDefinition = query({
  args: { playerKey: v.string(), speciesId: v.string(), contentVersion: v.number() },
  returns: fishingEncounterDefinitionValidator,
  handler: async (ctx, args) => {
    validatePlayerKey(args.playerKey);
    const save = await requireSave(ctx, args.playerKey);
    const activeAttempts = await findOpenAttempts(ctx, save._id);
    const attempt = activeAttempts.find(
      (row) => row.speciesId === args.speciesId && row.contentVersion === args.contentVersion,
    );
    if (!attempt) {
      fail("ACTIVE_DEFINITION_NOT_FOUND", "No active attempt owns that versioned fish definition");
    }
    return definitionForAttempt(attempt);
  },
});

export const listJournal = query({
  args: { playerKey: v.string(), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(journalEntryValidator),
  handler: async (ctx, args) => {
    validatePlayerKey(args.playerKey);
    const save = await requireSave(ctx, args.playerKey);
    const result = await ctx.db
      .query("fishingDiscoveries")
      .withIndex("by_save_id", (q) => q.eq("saveId", save._id))
      .paginate(args.paginationOpts);
    return {
      ...result,
      page: result.page.map((entry) => ({
        speciesId: entry.speciesId,
        caughtCount: entry.caughtCount,
        releasedCount: entry.releasedCount,
        escapedCount: entry.escapedCount,
        largestLengthCm: entry.largestLengthCm,
        firstCaughtDay: entry.firstCaughtDay,
        clueMask: entry.clueMask,
        photographed: entry.photographed,
      })),
    };
  },
});

export const equip = mutation({
  args: {
    playerKey: v.string(),
    rodFrameId: v.string(),
    lineId: v.string(),
    lureId: v.string(),
  },
  returns: profileResultValidator,
  handler: async (ctx, args) => {
    validatePlayerKey(args.playerKey);
    const save = await requireSave(ctx, args.playerKey);
    const now = Date.now();
    const profile = await ensureProfile(ctx, save._id, now);
    const requested = [args.rodFrameId, args.lineId, args.lureId];
    if (requested.some((gearId) => !profile.ownedGearIds.includes(gearId))) {
      fail("GEAR_NOT_OWNED", "Only owned fishing gear can be equipped");
    }
    if (!ROD_TAGS[args.rodFrameId] || !LINE_TAGS[args.lineId] || !LURE_TAGS[args.lureId]) {
      fail("INVALID_GEAR", "Requested fishing gear is unknown");
    }
    if (args.lineId === "deep_braid" && args.rodFrameId === "reed_frame") {
      fail("INCOMPATIBLE_GEAR", "Deep braid requires a reinforced rod frame");
    }
    await ctx.db.patch(profile._id, {
      rodFrameId: args.rodFrameId,
      lineId: args.lineId,
      lureId: args.lureId,
      updatedAt: now,
    });
    return profileResult({
      ...profile,
      rodFrameId: args.rodFrameId,
      lineId: args.lineId,
      lureId: args.lureId,
    });
  },
});

export const setComfort = mutation({
  args: { playerKey: v.string(), assistPreset: assistPresetValidator },
  returns: profileResultValidator,
  handler: async (ctx, args) => {
    validatePlayerKey(args.playerKey);
    const save = await requireSave(ctx, args.playerKey);
    const now = Date.now();
    const profile = await ensureProfile(ctx, save._id, now);
    await ctx.db.patch(profile._id, { assistPreset: args.assistPreset, updatedAt: now });
    return profileResult({ ...profile, assistPreset: args.assistPreset });
  },
});

export const expireAttempts = internalMutation({
  args: { now: v.optional(v.number()), limit: v.optional(v.number()) },
  returns: v.object({ expired: v.number(), deleted: v.number(), hasMore: v.boolean() }),
  handler: async (ctx, args): Promise<{ expired: number; deleted: number; hasMore: boolean }> => {
    const now = args.now ?? Date.now();
    const limit = Math.max(
      1,
      Math.min(CLEANUP_BATCH_MAX, Math.floor(args.limit ?? CLEANUP_BATCH_MAX)),
    );
    const expired = await ctx.db
      .query("fishingAttempts")
      .withIndex("by_status_and_expires_at", (q) => q.eq("status", "open").lte("expiresAt", now))
      .take(limit);
    for (const attempt of expired) {
      // Attempts can share a profile; serial restoration prevents lost quantity updates.
      // oxlint-disable-next-line no-await-in-loop
      await closeExpiredAttempt(ctx, attempt, now);
    }

    const remaining = limit - expired.length;
    let deleted = 0;
    if (remaining > 0) {
      for (const status of ["abandoned", "completed"] as const) {
        // The second bounded lookup depends on the first lookup's remaining batch capacity.
        // oxlint-disable-next-line no-await-in-loop
        const rows = await ctx.db
          .query("fishingAttempts")
          .withIndex("by_status_and_delete_after", (q) =>
            q.eq("status", status).gt("deleteAfter", 0).lte("deleteAfter", now),
          )
          .take(remaining - deleted);
        for (const row of rows) {
          // Convex document deletion is transaction-local and this batch is capped at 50.
          // oxlint-disable-next-line no-await-in-loop
          await ctx.db.delete("fishingAttempts", row._id);
        }
        deleted += rows.length;
        if (expired.length + deleted >= limit) break;
      }
    }
    const result = {
      expired: expired.length,
      deleted,
      hasMore: expired.length + deleted === limit,
    };
    if (result.hasMore) {
      await ctx.scheduler.runAfter(0, internal.fishing.expireAttempts, { now, limit });
    }
    return result;
  },
});
