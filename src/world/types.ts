import type { AreaId, HabitatId } from "../fishing";
import type { Facing } from "../game/events";

export const PLAYABLE_AREA_IDS = [
  "mosslight_terrace",
  "reedwake_crossing",
  "siltglass_conservatory",
] as const satisfies readonly AreaId[];
export type PlayableAreaId = (typeof PLAYABLE_AREA_IDS)[number];

export type WorldPoint = { readonly x: number; readonly y: number };
export type WorldBounds = {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
};

export type RectCollision = {
  readonly id: string;
  readonly kind: "rect";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};
export type CircleCollision = {
  readonly id: string;
  readonly kind: "circle";
  readonly x: number;
  readonly y: number;
  readonly radius: number;
};
export type CollisionShape = RectCollision | CircleCollision;

export type SpawnDefinition = WorldPoint & {
  readonly id: string;
  readonly facing: Facing;
};

export type PortalDefinition = WorldPoint & {
  readonly id: string;
  readonly label: string;
  readonly radius: number;
  readonly destinationAreaId: PlayableAreaId;
  readonly destinationSpawnId: string;
  readonly returnPortalId: string;
  readonly requiredFlag?: "glassway_tuned";
};

export type DockDefinition = WorldPoint & {
  readonly id: string;
  readonly label: string;
  readonly radius: number;
  readonly habitatId: HabitatId;
};

export type WorldInteractionDefinition = WorldPoint & {
  readonly id: string;
  readonly label: string;
  readonly radius: number;
  readonly kind: "npc" | "inspect" | "sit";
  readonly requiredFlag?: "olo_intro";
  readonly grantsFlag?: "olo_intro" | "glassway_tuned";
};

export type PropKind =
  | "cabin"
  | "garden"
  | "tree"
  | "fern"
  | "flower"
  | "rock"
  | "reed"
  | "beacon"
  | "boardwalk"
  | "glasshouse"
  | "pool"
  | "wayfinder";

export type PropDefinition = WorldPoint & {
  readonly id: string;
  readonly kind: PropKind;
  readonly width?: number;
  readonly height?: number;
  readonly depth: "ground" | "low" | "canopy";
  readonly accent?: number;
};

export type WildlifeSpeciesId =
  | "terrace_frog"
  | "lampmoth"
  | "terrace_finch"
  | "reedwake_heron"
  | "dragonfly"
  | "mudskipper"
  | "glassbeetle"
  | "dew_gecko"
  | "glowmoth";

export type WildlifeRecipe = {
  readonly speciesId: WildlifeSpeciesId;
  readonly count: number;
  readonly color: number;
  readonly speed: number;
  readonly anchors: readonly WorldPoint[];
};

export type NpcDefinition = {
  readonly id: "olo" | "iven";
  readonly displayName: string;
  readonly color: number;
  readonly interactionId: string;
  readonly anchors: readonly WorldPoint[];
};

export type AreaPalette = {
  readonly background: number;
  readonly ground: number;
  readonly groundAccent: number;
  readonly water: number;
  readonly waterAccent: number;
  readonly path: number;
  readonly structure: number;
  readonly highlight: number;
};

export type AreaDefinition = {
  readonly id: PlayableAreaId;
  readonly displayName: string;
  readonly subtitle: string;
  readonly width: number;
  readonly height: number;
  readonly bounds: WorldBounds;
  readonly palette: AreaPalette;
  readonly defaultSpawnId: string;
  readonly spawns: readonly SpawnDefinition[];
  readonly portals: readonly PortalDefinition[];
  readonly docks: readonly DockDefinition[];
  readonly interactions: readonly WorldInteractionDefinition[];
  readonly collisions: readonly CollisionShape[];
  readonly props: readonly PropDefinition[];
  readonly wildlife: readonly WildlifeRecipe[];
  readonly npcs: readonly NpcDefinition[];
};

export type InteractionKind = "travel" | "fishing" | "npc" | "inspect" | "sit";
export type NearbyWorldInteraction = WorldPoint & {
  readonly id: string;
  readonly label: string;
  readonly kind: InteractionKind;
  readonly distance: number;
  readonly portalId?: string;
  readonly dockId?: string;
  readonly habitatId?: HabitatId;
  readonly interactionId?: string;
  readonly locked: boolean;
};

export type WorldPosition = WorldPoint & {
  readonly areaId: PlayableAreaId;
  readonly facing: Facing;
};
