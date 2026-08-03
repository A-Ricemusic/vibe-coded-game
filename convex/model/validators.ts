import { v } from "convex/values";

export const facingValidator = v.union(
  v.literal("up"),
  v.literal("down"),
  v.literal("left"),
  v.literal("right"),
);

export const playableAreaIdValidator = v.union(
  v.literal("mosslight_terrace"),
  v.literal("reedwake_crossing"),
  v.literal("siltglass_conservatory"),
);

export const worldInteractionIdValidator = v.union(
  v.literal("olo_intro"),
  v.literal("glassway_marker"),
);

export const gameSaveFields = {
  playerKey: v.string(),
  schemaVersion: v.number(),
  revision: v.number(),
  day: v.number(),
  stamina: v.number(),
  coins: v.number(),
  player: v.object({
    x: v.number(),
    y: v.number(),
    facing: facingValidator,
  }),
  inventory: v.array(v.object({ itemId: v.string(), quantity: v.number() })),
  plots: v.array(
    v.object({
      plotId: v.number(),
      cropId: v.optional(v.string()),
      stage: v.number(),
      wateredToday: v.boolean(),
    }),
  ),
  beaconRelit: v.boolean(),
  currentAreaId: v.optional(playableAreaIdValidator),
  currentSpawnId: v.optional(v.string()),
  worldRevision: v.optional(v.number()),
  lastTransitionId: v.optional(v.string()),
  lastTransitionFromAreaId: v.optional(playableAreaIdValidator),
  lastTransitionPortalId: v.optional(v.string()),
  updatedAt: v.number(),
};

export const gameSaveValidator = v.object({
  _id: v.id("gameSaves"),
  _creationTime: v.number(),
  ...gameSaveFields,
});

export const invitationValidator = v.union(
  v.literal("still"),
  v.literal("twitch"),
  v.literal("drift"),
  v.literal("skim"),
);

export const fishRarityValidator = v.union(
  v.literal("common"),
  v.literal("unusual"),
  v.literal("rare"),
  v.literal("wonder"),
);

export const fishingAttemptStatusValidator = v.union(
  v.literal("open"),
  v.literal("completed"),
  v.literal("abandoned"),
);

export const reservationStateValidator = v.union(
  v.literal("reserved"),
  v.literal("consumed"),
  v.literal("restored"),
);

export const timeBandValidator = v.union(
  v.literal("dawn"),
  v.literal("day"),
  v.literal("dusk"),
  v.literal("night"),
);

export const weatherValidator = v.union(
  v.literal("clear"),
  v.literal("drizzle"),
  v.literal("rain"),
  v.literal("storm_afterglow"),
);

export const tideValidator = v.union(
  v.literal("low"),
  v.literal("rising"),
  v.literal("high"),
  v.literal("falling"),
);

export const assistPresetValidator = v.union(
  v.literal("standard"),
  v.literal("natural"),
  v.literal("gentle"),
  v.literal("story"),
  v.literal("brisk"),
);

export const requestedDispositionValidator = v.union(
  v.literal("keep"),
  v.literal("release"),
  v.literal("donate"),
  v.literal("request"),
  v.literal("photograph_release"),
  v.literal("escaped"),
);

export const canonicalDispositionValidator = requestedDispositionValidator;

export const transcriptOutcomeValidator = v.union(v.literal("landed"), v.literal("escaped"));

export const transcriptReasonValidator = v.union(
  v.literal("harmony"),
  v.literal("fray"),
  v.literal("phrase_cap"),
  v.literal("missed_bite"),
  v.literal("let_go"),
);

export const fishingPhraseTranscriptValidator = v.object({
  phraseIndex: v.number(),
  tapIntervalsMs: v.array(v.number()),
  alignmentPermille: v.number(),
});

export const fishingTranscriptValidator = v.object({
  durationMs: v.number(),
  outcome: transcriptOutcomeValidator,
  reason: transcriptReasonValidator,
  phrases: v.array(fishingPhraseTranscriptValidator),
});

export const fishingCompletionValidator = v.object({
  disposition: canonicalDispositionValidator,
  caught: v.boolean(),
  harmony: v.number(),
  fray: v.number(),
  qualityPermille: v.number(),
  lengthCm: v.number(),
  qualityBand: v.union(v.literal("standard"), v.literal("fine"), v.literal("record")),
  inventoryQuantity: v.number(),
  favorGranted: v.number(),
  clueRevealed: v.boolean(),
});

export const fishingEncounterDefinitionValidator = v.object({
  contentVersion: v.number(),
  rarity: fishRarityValidator,
  difficulty: v.number(),
  phraseCap: v.number(),
  sizeMinimumCm: v.number(),
  sizeMaximumCm: v.number(),
  releaseFavor: v.number(),
  phraseIntervalsMs: v.array(v.array(v.number())),
});

export const fishingAttemptFields = {
  saveId: v.id("gameSaves"),
  // Kept optional while legacy dev rows are retained; authorization uses saveId.
  playerKey: v.optional(v.string()),
  attemptId: v.string(),
  habitatId: v.string(),
  day: v.number(),
  invitation: invitationValidator,
  speciesId: v.string(),
  seed: v.string(),
  contentVersion: v.number(),
  biteDelayMs: v.number(),
  difficulty: v.number(),
  rarity: fishRarityValidator,
  phraseCap: v.number(),
  assistPreset: v.optional(assistPresetValidator),
  definitionSnapshot: v.optional(fishingEncounterDefinitionValidator),
  poolSpeciesIds: v.optional(v.array(v.string())),
  wonderEligible: v.optional(v.boolean()),
  encounterOrdinal: v.optional(v.number()),
  reservationItemId: v.optional(v.string()),
  reservationQuantity: v.optional(v.number()),
  reservationState: v.optional(reservationStateValidator),
  status: fishingAttemptStatusValidator,
  startedAt: v.number(),
  expiresAt: v.number(),
  updatedAt: v.number(),
  transcript: v.optional(fishingTranscriptValidator),
  completion: v.optional(fishingCompletionValidator),
  deleteAfter: v.optional(v.number()),
};

export const fishingAttemptValidator = v.object({
  _id: v.id("fishingAttempts"),
  _creationTime: v.number(),
  ...fishingAttemptFields,
});

export const fishingDiscoveryFields = {
  saveId: v.id("gameSaves"),
  speciesId: v.string(),
  caughtCount: v.number(),
  releasedCount: v.number(),
  escapedCount: v.number(),
  largestLengthCm: v.number(),
  firstCaughtDay: v.optional(v.number()),
  clueMask: v.number(),
  photographed: v.boolean(),
};

export const inventoryStackFields = {
  saveId: v.id("gameSaves"),
  speciesId: v.string(),
  qualityBand: v.union(v.literal("standard"), v.literal("fine"), v.literal("record")),
  quantity: v.number(),
  bestLengthCm: v.number(),
};

export const fishingCollectionStatsFields = {
  saveId: v.id("gameSaves"),
  discoveredSpecies: v.number(),
  totalCaught: v.number(),
  totalReleased: v.number(),
  totalEscaped: v.number(),
  wonderPhotographed: v.number(),
  keptQuantity: v.number(),
};

export const fishingProfileFields = {
  saveId: v.id("gameSaves"),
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
  updatedAt: v.number(),
};

export const habitatFishingProgressFields = {
  saveId: v.id("gameSaves"),
  habitatId: v.string(),
  favor: v.number(),
  commonMissStreak: v.number(),
  unusualMissStreak: v.number(),
  rareMissStreak: v.number(),
  wonderMissStreak: v.number(),
  wonderPity: v.number(),
  recentSpeciesIds: v.array(v.string()),
  restorationStage: v.number(),
  queuedSpeciesId: v.optional(v.string()),
  queuedSeed: v.optional(v.string()),
  queuedContentVersion: v.optional(v.number()),
  queuedDay: v.optional(v.number()),
  queuedWonderEligible: v.optional(v.boolean()),
  updatedAt: v.number(),
};

export const playerLocationFields = {
  saveId: v.id("gameSaves"),
  areaId: playableAreaIdValidator,
  x: v.number(),
  y: v.number(),
  facing: facingValidator,
  lastSpawnId: v.string(),
  locationRevision: v.number(),
  worldRevision: v.number(),
  updatedAt: v.number(),
};

export const areaProgressFields = {
  saveId: v.id("gameSaves"),
  areaId: playableAreaIdValidator,
  unlocked: v.boolean(),
  restorationStage: v.number(),
  oloIntroduced: v.boolean(),
  glasswayTuned: v.boolean(),
  unlockedAtDay: v.optional(v.number()),
  lastVisitDay: v.number(),
  updatedAt: v.number(),
};

export const worldTransitionReceiptFields = {
  saveId: v.id("gameSaves"),
  transitionId: v.string(),
  fromAreaId: playableAreaIdValidator,
  portalId: v.string(),
  requestWorldRevision: v.number(),
  resultAreaId: playableAreaIdValidator,
  resultSpawnId: v.string(),
  resultWorldRevision: v.number(),
  resultX: v.number(),
  resultY: v.number(),
  resultFacing: facingValidator,
  createdAt: v.number(),
  expiresAt: v.number(),
};
