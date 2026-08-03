import { isPointInBounds, isWalkablePoint } from "./collision";
import { getCollisionVisualKind } from "./collisionVisuals";
import { REEDWAKE_AREA } from "./areas/reedwake";
import { SILTGLASS_AREA } from "./areas/siltglass";
import { TERRACE_AREA } from "./areas/terrace";
import {
  PLAYABLE_AREA_IDS,
  type AreaDefinition,
  type DockDefinition,
  type PlayableAreaId,
  type PortalDefinition,
  type SpawnDefinition,
} from "./types";

export const WORLD_AREA_REGISTRY = {
  mosslight_terrace: TERRACE_AREA,
  reedwake_crossing: REEDWAKE_AREA,
  siltglass_conservatory: SILTGLASS_AREA,
} as const satisfies Readonly<Record<PlayableAreaId, AreaDefinition>>;

export const WORLD_PORTALS: readonly (PortalDefinition & {
  readonly sourceAreaId: PlayableAreaId;
})[] = PLAYABLE_AREA_IDS.flatMap((sourceAreaId) =>
  WORLD_AREA_REGISTRY[sourceAreaId].portals.map((portal) => ({ ...portal, sourceAreaId })),
);

export const WORLD_DOCKS: readonly (DockDefinition & {
  readonly areaId: PlayableAreaId;
})[] = PLAYABLE_AREA_IDS.flatMap((areaId) =>
  WORLD_AREA_REGISTRY[areaId].docks.map((dock) => ({ ...dock, areaId })),
);

export const DOCK_HABITATS = Object.fromEntries(
  WORLD_DOCKS.map((dock) => [dock.id, dock.habitatId]),
) as Readonly<Record<string, DockDefinition["habitatId"]>>;

export function isPlayableAreaId(value: unknown): value is PlayableAreaId {
  return (
    typeof value === "string" &&
    PLAYABLE_AREA_IDS.some((playableAreaId) => playableAreaId === value)
  );
}

export function getPlayableArea(areaId: PlayableAreaId): AreaDefinition {
  return WORLD_AREA_REGISTRY[areaId];
}

export function getWorldSpawn(
  areaId: PlayableAreaId,
  spawnId: string,
): SpawnDefinition | undefined {
  return WORLD_AREA_REGISTRY[areaId].spawns.find((spawn) => spawn.id === spawnId);
}

export function getWorldPortal(
  sourceAreaId: PlayableAreaId,
  portalId: string,
): PortalDefinition | undefined {
  return WORLD_AREA_REGISTRY[sourceAreaId].portals.find((portal) => portal.id === portalId);
}

export type PortalResolution = {
  readonly sourceAreaId: PlayableAreaId;
  readonly portalId: string;
  readonly destinationAreaId: PlayableAreaId;
  readonly destinationSpawn: SpawnDefinition;
};

export function resolvePortalDestination(input: {
  readonly sourceAreaId: PlayableAreaId;
  readonly portalId: string;
  readonly flags: ReadonlySet<string>;
}): PortalResolution {
  const portal = getWorldPortal(input.sourceAreaId, input.portalId);
  if (!portal) throw new RangeError("Portal does not belong to the current playable area");
  if (portal.requiredFlag && !input.flags.has(portal.requiredFlag)) {
    throw new RangeError(`Portal requires ${portal.requiredFlag}`);
  }
  const destinationSpawn = getWorldSpawn(portal.destinationAreaId, portal.destinationSpawnId);
  if (!destinationSpawn) throw new RangeError("Portal destination spawn is not registered");
  return {
    sourceAreaId: input.sourceAreaId,
    portalId: portal.id,
    destinationAreaId: portal.destinationAreaId,
    destinationSpawn,
  };
}

export type WorldRegistryValidation = {
  readonly valid: boolean;
  readonly issues: readonly string[];
};

function duplicates(values: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) repeated.add(value);
    seen.add(value);
  }
  return [...repeated];
}

export function validateWorldRegistry(): WorldRegistryValidation {
  const issues: string[] = [];
  if (Object.keys(WORLD_AREA_REGISTRY).length !== 3) issues.push("expected_exactly_three_areas");
  if (duplicates(WORLD_PORTALS.map((portal) => portal.id)).length > 0)
    issues.push("duplicate_portal_id");
  if (duplicates(WORLD_DOCKS.map((dock) => dock.id)).length > 0) issues.push("duplicate_dock_id");

  for (const areaId of PLAYABLE_AREA_IDS) {
    const area: AreaDefinition = WORLD_AREA_REGISTRY[areaId];
    const localIds = [
      ...area.spawns.map((entry) => entry.id),
      ...area.portals.map((entry) => entry.id),
      ...area.docks.map((entry) => entry.id),
      ...area.interactions.map((entry) => entry.id),
      ...area.props.map((entry) => entry.id),
      ...area.collisions.map((entry) => entry.id),
      ...area.npcs.map((entry) => entry.id),
    ];
    if (duplicates(localIds).length > 0) issues.push(`duplicate_local_id:${areaId}`);
    if (!area.spawns.some((spawn) => spawn.id === area.defaultSpawnId))
      issues.push(`missing_default_spawn:${areaId}`);
    if (area.wildlife.reduce((total, recipe) => total + recipe.count, 0) > 8)
      issues.push(`wildlife_cap:${areaId}`);

    for (const spawn of area.spawns) {
      if (!isWalkablePoint(area, spawn)) issues.push(`spawn_not_walkable:${areaId}:${spawn.id}`);
    }
    for (const portal of area.portals) {
      if (!isWalkablePoint(area, portal)) issues.push(`portal_not_walkable:${areaId}:${portal.id}`);
      const destination = WORLD_AREA_REGISTRY[portal.destinationAreaId];
      if (!destination.spawns.some((spawn) => spawn.id === portal.destinationSpawnId))
        issues.push(`portal_spawn_missing:${portal.id}`);
      const reciprocal = destination.portals.find(
        (candidate) => candidate.id === portal.returnPortalId,
      );
      if (!reciprocal || reciprocal.destinationAreaId !== areaId)
        issues.push(`portal_not_reciprocal:${portal.id}`);
    }
    for (const dock of area.docks) {
      if (!isWalkablePoint(area, dock)) issues.push(`dock_not_walkable:${areaId}:${dock.id}`);
    }
    for (const interaction of area.interactions) {
      if (!isWalkablePoint(area, interaction))
        issues.push(`interaction_not_walkable:${areaId}:${interaction.id}`);
    }
    for (const npc of area.npcs) {
      if (!area.interactions.some((interaction) => interaction.id === npc.interactionId))
        issues.push(`npc_interaction_missing:${areaId}:${npc.id}`);
      if (npc.anchors.some((anchor) => !isWalkablePoint(area, anchor)))
        issues.push(`npc_anchor_not_walkable:${areaId}:${npc.id}`);
    }
    for (const recipe of area.wildlife) {
      if (recipe.anchors.length === 0)
        issues.push(`invalid_wildlife_recipe:${areaId}:${recipe.speciesId}`);
      if (recipe.anchors.some((anchor) => !isPointInBounds(anchor, area.bounds)))
        issues.push(`wildlife_anchor_out_of_bounds:${areaId}:${recipe.speciesId}`);
    }
    for (const collision of area.collisions) {
      if (!getCollisionVisualKind(collision.id))
        issues.push(`collision_not_visually_mapped:${areaId}:${collision.id}`);
    }
  }
  return { valid: issues.length === 0, issues };
}
