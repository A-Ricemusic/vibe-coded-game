import {
  AREA_IDS,
  BEHAVIOR_IDS,
  CHALLENGE_IDS,
  RARITY_IDS,
  TIDE_IDS,
  TIME_BANDS,
  WEATHER_IDS,
  type AreaId,
  type BehaviorDefinition,
  type BehaviorId,
  type ChallengeId,
  type FishSpecies,
  type HabitatId,
  type InvitationMotion,
  type LineageId,
  type RarityId,
} from "./types";
import { AUTHORED_SPECIES_IDENTITIES } from "./species-identities";

export const FISHING_CONTENT_VERSION = 1;
export const BETWEEN_PHRASE_PAUSE_MS = 650;
export const MAX_ENCOUNTER_PHRASES = 7;
export const MIN_CONTEXT_POOL_SIZE = 6;
export const MAX_CONTEXT_POOL_SIZE = 12;

export type LineageRecipe = {
  readonly id: LineageId;
  readonly displayName: string;
  readonly singular: string;
  readonly silhouette: string;
  readonly lore: string;
  readonly palette: readonly [string, string, string];
  readonly soundStem: string;
};

const LINEAGE_RECIPES: readonly LineageRecipe[] = [
  {
    id: "lantern_minnows",
    displayName: "Lantern Minnows",
    singular: "Minnow",
    silhouette: "lantern-drop",
    lore: "keeps a pocket of warm light beneath its belly",
    palette: ["#f3d67a", "#78c8b4", "#264b45"],
    soundStem: "glassdrop",
  },
  {
    id: "velvet_loaches",
    displayName: "Velvet Loaches",
    singular: "Loach",
    silhouette: "velvet-crescent",
    lore: "brushes silt into soft crescent trails",
    palette: ["#b38b9f", "#ddc7ac", "#413444"],
    soundStem: "softreed",
  },
  {
    id: "button_perch",
    displayName: "Button Perch",
    singular: "Perch",
    silhouette: "button-round",
    lore: "rests among round leaves like a misplaced button",
    palette: ["#d49b5b", "#8ec58a", "#3d5039"],
    soundStem: "woodtap",
  },
  {
    id: "ribbon_dace",
    displayName: "Ribbon Dace",
    singular: "Dace",
    silhouette: "ribbon-fork",
    lore: "stitches brief silver paths between shadows",
    palette: ["#b8dbe0", "#7ea3c8", "#253c5c"],
    soundStem: "threadchime",
  },
  {
    id: "reed_sailers",
    displayName: "Reed Sailers",
    singular: "Sailer",
    silhouette: "reed-sail",
    lore: "raises a leaf-thin fin to read the current",
    palette: ["#d7c68a", "#7b9b62", "#344532"],
    soundStem: "reedflutter",
  },
  {
    id: "mudwhistle_gobies",
    displayName: "Mudwhistle Gobies",
    singular: "Goby",
    silhouette: "goby-whisker",
    lore: "answers rain with a tiny clay-pot whistle",
    palette: ["#b98b68", "#e0bd7e", "#493a31"],
    soundStem: "claybonk",
  },
  {
    id: "tideglass_rays",
    displayName: "Tideglass Rays",
    singular: "Ray",
    silhouette: "glass-kite",
    lore: "bends reflections across its window-clear wings",
    palette: ["#9ddbe1", "#d8eef0", "#496f78"],
    soundStem: "waveglass",
  },
  {
    id: "thimble_eels",
    displayName: "Thimble Eels",
    singular: "Eel",
    silhouette: "thimble-coil",
    lore: "curls into reed hollows no wider than a thumb",
    palette: ["#a7bc74", "#e0d48d", "#46543a"],
    soundStem: "hollowhum",
  },
  {
    id: "prism_tetras",
    displayName: "Prism Tetras",
    singular: "Tetra",
    silhouette: "prism-diamond",
    lore: "turns one shaft of light into three quiet colors",
    palette: ["#e58ca8", "#80d4ce", "#5f4e84"],
    soundStem: "prismtick",
  },
  {
    id: "rainstep_trout",
    displayName: "Rainstep Trout",
    singular: "Trout",
    silhouette: "rain-step",
    lore: "climbs spillwater in measured rain-bright steps",
    palette: ["#6eb0c5", "#d2c679", "#334b5b"],
    soundStem: "rainwood",
  },
  {
    id: "spillway_sculpins",
    displayName: "Spillway Sculpins",
    singular: "Sculpin",
    silhouette: "stone-fan",
    lore: "holds to wet stone with broad patient fins",
    palette: ["#8f9b8f", "#d0a36d", "#3f4842"],
    soundStem: "stonedrum",
  },
  {
    id: "gloam_anglers",
    displayName: "Gloam Anglers",
    singular: "Angler",
    silhouette: "gloam-lure",
    lore: "carries a dim orchard-glow through black water",
    palette: ["#9b82c9", "#d9ce78", "#302c4f"],
    soundStem: "duskhum",
  },
  {
    id: "echo_catfish",
    displayName: "Echo Catfish",
    singular: "Catfish",
    silhouette: "echo-whisker",
    lore: "sends round questions along its listening whiskers",
    palette: ["#7794a5", "#d2b879", "#34444d"],
    soundStem: "softgong",
  },
  {
    id: "chime_char",
    displayName: "Chime Char",
    singular: "Char",
    silhouette: "chime-spindle",
    lore: "rings the water with a clear four-note wake",
    palette: ["#d8846f", "#eccd86", "#59383a"],
    soundStem: "waterchime",
  },
  {
    id: "kitefins",
    displayName: "Kitefins",
    singular: "Kitefin",
    silhouette: "wind-kite",
    lore: "leans its wide fin against underwater gusts",
    palette: ["#e0ae67", "#8ac5cf", "#44506d"],
    soundStem: "windstring",
  },
  {
    id: "cloud_skates",
    displayName: "Cloud Skates",
    singular: "Skate",
    silhouette: "cloud-wing",
    lore: "drifts beneath the surface like a low pale cloud",
    palette: ["#c9d9df", "#a3b7d7", "#536074"],
    soundStem: "airbrush",
  },
  {
    id: "brine_bells",
    displayName: "Brine Bells",
    singular: "Brinebell",
    silhouette: "bell-round",
    lore: "tolls once when fresh and salt currents meet",
    palette: ["#8ccac3", "#e2b66f", "#3e6262"],
    soundStem: "shellbell",
  },
  {
    id: "rootcoil_sturgeon",
    displayName: "Rootcoil Sturgeon",
    singular: "Sturgeon",
    silhouette: "root-armored",
    lore: "wears old root patterns along its quiet armor",
    palette: ["#aa835f", "#d5bd72", "#40392f"],
    soundStem: "rootdrum",
  },
] as const;

export const BEHAVIOR_DEFINITIONS: Readonly<Record<BehaviorId, BehaviorDefinition>> = {
  glider: {
    id: "glider",
    displayName: "Glider",
    description: "Long arcs and generous rests.",
    cue: { icon: "arc", caption: "A long ripple glides outward", audioToken: "water.arc" },
    gatePath: "arc",
    intervalPatterns: [[720], [700, 940], [680, 880, 1_020]],
  },
  pulsar: {
    id: "pulsar",
    displayName: "Pulsar",
    description: "Repeating sound-led phrases.",
    cue: { icon: "pulse", caption: "Round beats pulse in place", audioToken: "water.pulse" },
    gatePath: "pulse",
    intervalPatterns: [
      [540, 540],
      [500, 500, 780],
      [620, 620, 620, 840],
    ],
  },
  weaver: {
    id: "weaver",
    displayName: "Weaver",
    description: "Bright lateral crossing tells.",
    cue: { icon: "cross", caption: "Two wakes cross from side to side", audioToken: "water.cross" },
    gatePath: "cross",
    intervalPatterns: [
      [460, 680],
      [440, 620, 440],
      [520, 720, 520, 720],
    ],
  },
  diver: {
    id: "diver",
    displayName: "Diver",
    description: "Deep pulls and patient rebounds.",
    cue: { icon: "down", caption: "A deep ring sinks, then returns", audioToken: "water.deep" },
    gatePath: "dive",
    intervalPatterns: [
      [840, 520],
      [900, 540, 760],
      [820, 520, 820, 560],
    ],
  },
  drifter: {
    id: "drifter",
    displayName: "Drifter",
    description: "The current carries each phrase.",
    cue: {
      icon: "drift",
      caption: "The phrase drifts with the current",
      audioToken: "water.drift",
    },
    gatePath: "drift",
    intervalPatterns: [
      [760, 640],
      [700, 660, 620],
      [780, 700, 640, 580],
    ],
  },
  hider: {
    id: "hider",
    displayName: "Hider",
    description: "A patient pause opens the gate.",
    cue: { icon: "cover", caption: "The ripple waits beside cover", audioToken: "water.cover" },
    gatePath: "cover",
    intervalPatterns: [[980], [520, 1_020], [500, 960, 560]],
  },
  echoer: {
    id: "echoer",
    displayName: "Echoer",
    description: "One learned phrase returns transformed.",
    cue: { icon: "echo", caption: "The first ripple answers itself", audioToken: "water.echo" },
    gatePath: "echo",
    intervalPatterns: [
      [560, 820],
      [520, 760, 520],
      [600, 800, 600, 840],
    ],
  },
  spiraler: {
    id: "spiraler",
    displayName: "Spiraler",
    description: "Curved gates reward smooth steering.",
    cue: {
      icon: "spiral",
      caption: "A calm spiral opens across the water",
      audioToken: "water.spiral",
    },
    gatePath: "spiral",
    intervalPatterns: [
      [620, 760],
      [580, 700, 820],
      [560, 680, 780, 880],
    ],
  },
};

const AREA_HABITATS: Readonly<Record<AreaId, readonly HabitatId[]>> = {
  mosslight_terrace: ["terrace_pond", "beacon_rill"],
  reedwake_crossing: ["reed_channels", "open_crossing"],
  siltglass_conservatory: ["siltglass_pools"],
  copperrain_steps: ["copperrun"],
  gloamcap_hollows: ["gloam_pools"],
  ternwind_aerie: ["aerie_cisterns"],
  saltmirror_expanse: ["saltmirror_flats", "freshwater_lens"],
  lanternroot_deep: ["rootwell"],
  halo_reach: ["halo_basin"],
};

export const AREA_SPECIES_TOTALS: Readonly<Record<AreaId, number>> = {
  mosslight_terrace: 28,
  reedwake_crossing: 56,
  siltglass_conservatory: 32,
  copperrain_steps: 34,
  gloamcap_hollows: 38,
  ternwind_aerie: 30,
  saltmirror_expanse: 48,
  lanternroot_deep: 34,
  halo_reach: 24,
};

export const RARITY_TOTALS: Readonly<Record<RarityId, number>> = {
  common: 162,
  unusual: 98,
  rare: 48,
  wonder: 16,
};

export const CHALLENGE_TOTALS: Readonly<Record<ChallengeId, number>> = {
  stillwater: 114,
  rippling: 113,
  quickwater: 65,
  deepwater: 26,
  confluence: 6,
};

function buildQuotaSequence<T extends string>(
  values: readonly T[],
  totals: Readonly<Record<T, number>>,
): readonly T[] {
  const grandTotal = values.reduce((sum, value) => sum + totals[value], 0);
  const assigned = new Map<T, number>(values.map((value) => [value, 0]));
  const result: T[] = [];
  for (let index = 0; index < grandTotal; index += 1) {
    let selected = values[0];
    let greatestNeed = Number.NEGATIVE_INFINITY;
    for (const value of values) {
      const used = assigned.get(value) ?? 0;
      if (used >= totals[value]) continue;
      const need = ((index + 1) * totals[value]) / grandTotal - used;
      if (need > greatestNeed) {
        greatestNeed = need;
        selected = value;
      }
    }
    result.push(selected);
    assigned.set(selected, (assigned.get(selected) ?? 0) + 1);
  }
  return result;
}

const AREA_SEQUENCE = buildQuotaSequence(AREA_IDS, AREA_SPECIES_TOTALS);
const RARITY_SEQUENCE = buildQuotaSequence(RARITY_IDS, RARITY_TOTALS);
const CHALLENGE_SEQUENCE = buildQuotaSequence(CHALLENGE_IDS, CHALLENGE_TOTALS);

const CHALLENGE_DIFFICULTY: Readonly<Record<ChallengeId, 0 | 1 | 2 | 3 | 4>> = {
  stillwater: 0,
  rippling: 1,
  quickwater: 2,
  deepwater: 3,
  confluence: 4,
};

const RARITY_VALUE: Readonly<Record<RarityId, number>> = {
  common: 1,
  unusual: 2,
  rare: 4,
  wonder: 8,
};

const BEHAVIOR_INVITATIONS: Readonly<Record<BehaviorId, readonly InvitationMotion[]>> = {
  glider: ["still", "drift"],
  pulsar: ["twitch", "still"],
  weaver: ["twitch", "skim"],
  diver: ["still", "twitch"],
  drifter: ["drift", "skim"],
  hider: ["still", "drift"],
  echoer: ["twitch", "drift"],
  spiraler: ["skim", "drift"],
};

function slug(value: string): string {
  return value
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/(^-|-$)/g, "");
}

function displayEpithet(value: string): string {
  return value.replaceAll(/([a-z])([A-Z])/g, "$1 $2");
}

function compileCatalog(): readonly FishSpecies[] {
  const areaCounts = new Map<AreaId, number>(AREA_IDS.map((areaId) => [areaId, 0]));
  return LINEAGE_RECIPES.flatMap((lineage, lineageIndex) =>
    AUTHORED_SPECIES_IDENTITIES[lineage.id].map(([epithet, fieldNote], lineageSlot) => {
      const catalogIndex = lineageIndex * 18 + lineageSlot;
      const areaId = AREA_SEQUENCE[catalogIndex];
      const areaSlot = areaCounts.get(areaId) ?? 0;
      areaCounts.set(areaId, areaSlot + 1);
      const areaHabitats = AREA_HABITATS[areaId];
      const primaryHabitatId = areaHabitats[areaSlot % areaHabitats.length];
      const challenge = CHALLENGE_SEQUENCE[catalogIndex];
      const difficulty = CHALLENGE_DIFFICULTY[challenge];
      const rarity = RARITY_SEQUENCE[catalogIndex];
      const rarityValue = RARITY_VALUE[rarity];
      const behaviorId = BEHAVIOR_IDS[(lineageSlot + lineageIndex * 3) % BEHAVIOR_IDS.length];
      const displayName = `${displayEpithet(epithet)} ${lineage.singular}`;
      const minimumLength = 7 + lineageIndex * 3 + lineageSlot;
      const identitySlug = slug(epithet);
      return {
        id: `${lineage.id}.${String(lineageSlot + 1).padStart(2, "0")}.${identitySlug}`,
        contentVersion: FISHING_CONTENT_VERSION,
        displayName,
        description: `${displayName} ${lineage.lore}.`,
        ecologyNote: fieldNote,
        discoveryText: fieldNote,
        lineageId: lineage.id,
        silhouette: lineage.silhouette,
        areaId,
        primaryHabitatId,
        habitatIds: areaHabitats,
        timeBand: TIME_BANDS[areaSlot % TIME_BANDS.length],
        preferredWeather: WEATHER_IDS[(lineageSlot + lineageIndex) % WEATHER_IDS.length],
        preferredTide: TIDE_IDS[(lineageSlot * 3 + lineageIndex) % TIDE_IDS.length],
        minimumRestorationStage: 0,
        behaviorId,
        rarity,
        challenge,
        difficulty,
        phraseCap: difficulty <= 1 ? 5 : difficulty <= 3 ? 6 : 7,
        minBeatIntervalMs: 300 - difficulty * 10,
        baseWeight: 12 / rarityValue,
        preferredInvitations: BEHAVIOR_INVITATIONS[behaviorId],
        sizeBandCm: [minimumLength, minimumLength + 6 + rarityValue * 2],
        releaseFavor: rarityValue + ((lineageIndex + lineageSlot) % 3),
        sellValue: 18 + rarityValue * 16 + lineageIndex * 3 + lineageSlot,
        requestTags: [lineage.id, behaviorId, areaId, `specimen:${identitySlug}`],
        journalPose: `${identitySlug}.${behaviorId}.journal`,
        museumCategory: `${lineage.id}.${areaId}`,
        palette: lineage.palette,
        soundTokens: [
          `${lineage.soundStem}.${identitySlug}.approach`,
          `${lineage.soundStem}.${identitySlug}.pull`,
          `${lineage.soundStem}.${identitySlug}.breath`,
          `${lineage.soundStem}.${identitySlug}.landing`,
        ],
      } satisfies FishSpecies;
    }),
  );
}

export const FISH_CATALOG: readonly FishSpecies[] = compileCatalog();
export const FISH_BY_ID: ReadonlyMap<string, FishSpecies> = new Map(
  FISH_CATALOG.map((species) => [species.id, species]),
);

export function getFishSpecies(speciesId: string): FishSpecies | undefined {
  return FISH_BY_ID.get(speciesId);
}

export function getLineageRecipe(lineageId: LineageId): LineageRecipe | undefined {
  return LINEAGE_RECIPES.find((recipe) => recipe.id === lineageId);
}

export function getAreaHabitats(areaId: AreaId): readonly HabitatId[] {
  return AREA_HABITATS[areaId];
}

export function getBehaviorDefinition(behaviorId: BehaviorId): BehaviorDefinition {
  return BEHAVIOR_DEFINITIONS[behaviorId];
}
