export const INVITATION_MOTIONS = ["still", "twitch", "drift", "skim"] as const;
export type InvitationMotion = (typeof INVITATION_MOTIONS)[number];

export const FISHING_ACCESSIBILITY_PRESET_IDS = ["story", "gentle", "natural", "brisk"] as const;
export type FishingAccessibilityPresetId = (typeof FISHING_ACCESSIBILITY_PRESET_IDS)[number];

export type SteeringAssist = "strong" | "light" | "none";

export type FishingAccessibilitySettings = {
  readonly presetId: FishingAccessibilityPresetId;
  readonly displayName: string;
  readonly toleranceMultiplier: 1.8 | 1.4 | 1 | 0.85;
  readonly frayGainMultiplier: number;
  readonly frayRecoveryMultiplier: number;
  readonly frayCanEndCatch: boolean;
  readonly steeringAssist: SteeringAssist;
  readonly callReplay: boolean;
  readonly autoSteer: boolean;
  readonly autoEcho: boolean;
  readonly oneButtonControls: boolean;
  readonly encounterSpeed: number;
  readonly infiniteInvitationWindow: boolean;
};

export type FishingAccessibilityOverrides = Partial<
  Pick<
    FishingAccessibilitySettings,
    | "autoSteer"
    | "autoEcho"
    | "oneButtonControls"
    | "callReplay"
    | "encounterSpeed"
    | "infiniteInvitationWindow"
  >
>;

export const DISPOSITIONS = [
  "keep",
  "release",
  "donate",
  "request",
  "photograph_release",
  "escaped",
] as const;
export type Disposition = (typeof DISPOSITIONS)[number];

export const AREA_IDS = [
  "mosslight_terrace",
  "reedwake_crossing",
  "siltglass_conservatory",
  "copperrain_steps",
  "gloamcap_hollows",
  "ternwind_aerie",
  "saltmirror_expanse",
  "lanternroot_deep",
  "halo_reach",
] as const;
export type AreaId = (typeof AREA_IDS)[number];

export const HABITAT_IDS = [
  "terrace_pond",
  "beacon_rill",
  "reed_channels",
  "open_crossing",
  "siltglass_pools",
  "copperrun",
  "gloam_pools",
  "aerie_cisterns",
  "saltmirror_flats",
  "freshwater_lens",
  "rootwell",
  "halo_basin",
] as const;
export type HabitatId = (typeof HABITAT_IDS)[number];

export const TIME_BANDS = ["dawn", "day", "dusk", "night"] as const;
export type TimeBand = (typeof TIME_BANDS)[number];
export const WEATHER_IDS = ["clear", "drizzle", "rain", "storm_afterglow"] as const;
export type WeatherId = (typeof WEATHER_IDS)[number];
export const TIDE_IDS = ["low", "rising", "high", "falling"] as const;
export type TideId = (typeof TIDE_IDS)[number];

export const RARITY_IDS = ["common", "unusual", "rare", "wonder"] as const;
export type RarityId = (typeof RARITY_IDS)[number];
export const CHALLENGE_IDS = [
  "stillwater",
  "rippling",
  "quickwater",
  "deepwater",
  "confluence",
] as const;
export type ChallengeId = (typeof CHALLENGE_IDS)[number];

export const BEHAVIOR_IDS = [
  "glider",
  "pulsar",
  "weaver",
  "diver",
  "drifter",
  "hider",
  "echoer",
  "spiraler",
] as const;
export type BehaviorId = (typeof BEHAVIOR_IDS)[number];

export const LINEAGE_IDS = [
  "lantern_minnows",
  "velvet_loaches",
  "button_perch",
  "ribbon_dace",
  "reed_sailers",
  "mudwhistle_gobies",
  "tideglass_rays",
  "thimble_eels",
  "prism_tetras",
  "rainstep_trout",
  "spillway_sculpins",
  "gloam_anglers",
  "echo_catfish",
  "chime_char",
  "kitefins",
  "cloud_skates",
  "brine_bells",
  "rootcoil_sturgeon",
] as const;
export type LineageId = (typeof LINEAGE_IDS)[number];

export type PhraseCue = {
  readonly icon: string;
  readonly caption: string;
  readonly audioToken: string;
};

export type BehaviorDefinition = {
  readonly id: BehaviorId;
  readonly displayName: string;
  readonly description: string;
  readonly cue: PhraseCue;
  readonly gatePath: "arc" | "pulse" | "cross" | "dive" | "drift" | "cover" | "echo" | "spiral";
  readonly intervalPatterns: readonly (readonly number[])[];
};

export type FishSpecies = {
  readonly id: string;
  readonly contentVersion: number;
  readonly displayName: string;
  readonly description: string;
  readonly ecologyNote: string;
  readonly discoveryText: string;
  readonly lineageId: LineageId;
  readonly silhouette: string;
  readonly areaId: AreaId;
  readonly primaryHabitatId: HabitatId;
  readonly habitatIds: readonly HabitatId[];
  readonly timeBand: TimeBand;
  readonly preferredWeather: WeatherId;
  readonly preferredTide: TideId;
  readonly minimumRestorationStage: 0 | 1 | 2 | 3;
  readonly behaviorId: BehaviorId;
  readonly rarity: RarityId;
  readonly challenge: ChallengeId;
  readonly difficulty: 0 | 1 | 2 | 3 | 4;
  readonly phraseCap: 5 | 6 | 7;
  readonly minBeatIntervalMs: number;
  readonly baseWeight: number;
  readonly preferredInvitations: readonly InvitationMotion[];
  readonly sizeBandCm: readonly [number, number];
  readonly releaseFavor: number;
  readonly sellValue: number;
  readonly requestTags: readonly string[];
  readonly journalPose: string;
  readonly museumCategory: string;
  readonly palette: readonly [string, string, string];
  readonly soundTokens: readonly [string, string, string, string];
};

export type FishingContext = {
  readonly areaId: AreaId;
  readonly habitatId: HabitatId;
  readonly timeBand: TimeBand;
  readonly weather: WeatherId;
  readonly tide: TideId;
  readonly restorationStage: 0 | 1 | 2 | 3;
  readonly day: number;
  readonly gearTags: readonly string[];
};

export type WeightedSpecies = {
  readonly species: FishSpecies;
  readonly weight: number;
  readonly normalizedWeight: number;
};

export type EncounterSelection = {
  readonly species: FishSpecies;
  readonly pool: readonly WeightedSpecies[];
  readonly roll: number;
};

export type EncounterPhrase = {
  readonly phraseIndex: number;
  readonly beatIntervalsMs: readonly number[];
  readonly cue: PhraseCue;
  readonly gatePath: BehaviorDefinition["gatePath"];
};

export type IntervalGrade = "perfect" | "good" | "close" | "miss";
export type PhraseScore = {
  readonly intervalGrades: readonly IntervalGrade[];
  readonly intervalPoints: readonly number[];
  readonly meanPoints: number;
  readonly rank: IntervalGrade;
  readonly timingHarmonyGain: number;
};

export type HarmonyFray = {
  readonly harmony: number;
  readonly fray: number;
};

export type PhraseTranscript = {
  readonly phraseIndex: number;
  readonly tapIntervalsMs: readonly number[];
  readonly alignmentPermille: number;
};

export type FishingTranscript = {
  readonly durationMs: number;
  readonly outcome: "landed" | "escaped";
  readonly reason: "harmony" | "fray" | "phrase_cap" | "missed_bite" | "let_go";
  readonly phrases: readonly PhraseTranscript[];
};

export type TranscriptValidation = {
  readonly valid: boolean;
  readonly issues: readonly string[];
  readonly landed: boolean;
  readonly meters: HarmonyFray;
  readonly averageAlignmentPermille: number;
  readonly qualityPermille: number;
};

export type CanonicalFishingResult = {
  readonly attemptId: string;
  readonly speciesId: string;
  readonly rarity: RarityId;
  readonly disposition: Disposition;
  readonly caught: boolean;
  readonly harmony: number;
  readonly fray: number;
  readonly qualityPermille: number;
  readonly lengthCm: number;
  readonly qualityBand: "standard" | "fine" | "record";
  readonly inventoryQuantity: number;
  readonly favorGranted: number;
  readonly clueRevealed: boolean;
  readonly status: "completed";
};
