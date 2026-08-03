import {
  AREA_SPECIES_TOTALS,
  BEHAVIOR_DEFINITIONS,
  FISH_CATALOG,
  getAreaHabitats,
  MAX_CONTEXT_POOL_SIZE,
  MIN_CONTEXT_POOL_SIZE,
  RARITY_TOTALS,
  CHALLENGE_TOTALS,
} from "./catalog";
import { compileContextPool } from "./encounter";
import {
  AREA_IDS,
  CHALLENGE_IDS,
  DISPOSITIONS,
  HABITAT_IDS,
  INVITATION_MOTIONS,
  LINEAGE_IDS,
  RARITY_IDS,
  TIDE_IDS,
  TIME_BANDS,
  WEATHER_IDS,
  type FishingContext,
  type Disposition,
  type InvitationMotion,
} from "./types";

export type CatalogValidation = {
  readonly valid: boolean;
  readonly issues: readonly string[];
};

export function isInvitationMotion(value: unknown): value is InvitationMotion {
  return typeof value === "string" && INVITATION_MOTIONS.some((motion) => motion === value);
}

export function isDisposition(value: unknown): value is Disposition {
  return typeof value === "string" && DISPOSITIONS.some((disposition) => disposition === value);
}

export function validateFishingContext(context: FishingContext): CatalogValidation {
  const issues: string[] = [];
  if (!AREA_IDS.includes(context.areaId)) issues.push("invalid_area");
  if (!HABITAT_IDS.includes(context.habitatId)) issues.push("invalid_habitat");
  if (
    AREA_IDS.includes(context.areaId) &&
    !getAreaHabitats(context.areaId).includes(context.habitatId)
  ) {
    issues.push("habitat_not_in_area");
  }
  if (!TIME_BANDS.includes(context.timeBand)) issues.push("invalid_time_band");
  if (!WEATHER_IDS.includes(context.weather)) issues.push("invalid_weather");
  if (!TIDE_IDS.includes(context.tide)) issues.push("invalid_tide");
  if (!Number.isInteger(context.day) || context.day < 1 || context.day > 100_000) {
    issues.push("invalid_day");
  }
  if (
    !Number.isInteger(context.restorationStage) ||
    context.restorationStage < 0 ||
    context.restorationStage > 3
  ) {
    issues.push("invalid_restoration_stage");
  }
  if (
    context.gearTags.length > 32 ||
    !context.gearTags.every((tag) => typeof tag === "string" && tag.length > 0 && tag.length <= 64)
  ) {
    issues.push("invalid_gear_tag");
  }
  return { valid: issues.length === 0, issues };
}

export function validateCatalog(): CatalogValidation {
  const issues: string[] = [];
  if (FISH_CATALOG.length !== 324) issues.push(`expected_324_species:${FISH_CATALOG.length}`);
  const ids = new Set(FISH_CATALOG.map((species) => species.id));
  const names = new Set(FISH_CATALOG.map((species) => species.displayName));
  const ecologyNotes = new Set(FISH_CATALOG.map((species) => species.ecologyNote));
  const journalPoses = new Set(FISH_CATALOG.map((species) => species.journalPose));
  if (ids.size !== FISH_CATALOG.length) issues.push("duplicate_species_id");
  if (names.size !== FISH_CATALOG.length) issues.push("duplicate_species_name");
  if (ecologyNotes.size !== FISH_CATALOG.length) issues.push("duplicate_ecology_note");
  if (journalPoses.size !== FISH_CATALOG.length) issues.push("duplicate_journal_pose");

  for (const areaId of AREA_IDS) {
    const actual = FISH_CATALOG.filter((species) => species.areaId === areaId).length;
    if (actual !== AREA_SPECIES_TOTALS[areaId]) issues.push(`area_total:${areaId}:${actual}`);
  }
  for (const rarity of RARITY_IDS) {
    const actual = FISH_CATALOG.filter((species) => species.rarity === rarity).length;
    if (actual !== RARITY_TOTALS[rarity]) issues.push(`rarity_total:${rarity}:${actual}`);
  }
  for (const challenge of CHALLENGE_IDS) {
    const actual = FISH_CATALOG.filter((species) => species.challenge === challenge).length;
    if (actual !== CHALLENGE_TOTALS[challenge])
      issues.push(`challenge_total:${challenge}:${actual}`);
  }
  for (const lineageId of LINEAGE_IDS) {
    const actual = FISH_CATALOG.filter((species) => species.lineageId === lineageId).length;
    if (actual !== 18) issues.push(`lineage_total:${lineageId}:${actual}`);
  }
  for (const species of FISH_CATALOG) {
    const behavior = BEHAVIOR_DEFINITIONS[species.behaviorId];
    if (species.description.trim().length < 30) issues.push(`description_missing:${species.id}`);
    if (species.ecologyNote.trim().length < 24) issues.push(`ecology_note_missing:${species.id}`);
    if (species.discoveryText.trim().length < 24)
      issues.push(`discovery_text_missing:${species.id}`);
    if (
      species.soundTokens.length !== 4 ||
      species.soundTokens.some((token) => token.length === 0)
    ) {
      issues.push(`sound_tokens_missing:${species.id}`);
    }
    if (
      behavior.intervalPatterns.some((pattern) =>
        pattern.some((interval) => interval < species.minBeatIntervalMs),
      )
    ) {
      issues.push(`beat_floor:${species.id}`);
    }
  }
  return { valid: issues.length === 0, issues };
}

export function buildValidationContexts(day = 1): readonly FishingContext[] {
  return HABITAT_IDS.flatMap((habitatId) => {
    const representative = FISH_CATALOG.find((species) => species.habitatIds.includes(habitatId));
    if (!representative) return [];
    return TIME_BANDS.map((timeBand) => ({
      areaId: representative.areaId,
      habitatId,
      timeBand,
      weather: "clear" as const,
      tide: "low" as const,
      restorationStage: 0 as const,
      day,
      gearTags: [],
    }));
  });
}

export function validateContextPools(): CatalogValidation {
  const issues: string[] = [];
  for (const context of buildValidationContexts()) {
    try {
      const pool = compileContextPool(context);
      if (pool.length < MIN_CONTEXT_POOL_SIZE || pool.length > MAX_CONTEXT_POOL_SIZE) {
        issues.push(`pool_size:${context.habitatId}:${context.timeBand}:${pool.length}`);
      }
      const weightTotal = pool.reduce((sum, entry) => sum + entry.normalizedWeight, 0);
      if (Math.abs(weightTotal - 1) > 0.000_000_1) {
        issues.push(`pool_weight:${context.habitatId}:${context.timeBand}:${weightTotal}`);
      }
    } catch (error: unknown) {
      issues.push(error instanceof Error ? error.message : "unknown_pool_error");
    }
  }
  return { valid: issues.length === 0, issues };
}
