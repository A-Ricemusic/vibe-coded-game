import type { AreaDefinition, NearbyWorldInteraction, WorldPoint } from "./types";

const INTERACTION_PRIORITY = {
  travel: 0,
  fishing: 1,
  npc: 2,
  inspect: 3,
  sit: 4,
} as const;

function distanceTo(origin: WorldPoint, target: WorldPoint): number {
  return Math.hypot(origin.x - target.x, origin.y - target.y);
}

export function listNearbyInteractions(input: {
  readonly area: AreaDefinition;
  readonly player: WorldPoint;
  readonly flags: ReadonlySet<string>;
}): readonly NearbyWorldInteraction[] {
  const portals: NearbyWorldInteraction[] = input.area.portals.flatMap((portal) => {
    const distance = distanceTo(input.player, portal);
    if (distance > portal.radius) return [];
    const locked = portal.requiredFlag !== undefined && !input.flags.has(portal.requiredFlag);
    return [
      {
        id: portal.id,
        portalId: portal.id,
        kind: "travel",
        label: locked ? `${portal.label} · locked` : portal.label,
        x: portal.x,
        y: portal.y,
        distance,
        locked,
      },
    ];
  });
  const docks: NearbyWorldInteraction[] = input.area.docks.flatMap((dock) => {
    const distance = distanceTo(input.player, dock);
    return distance <= dock.radius
      ? [
          {
            id: dock.id,
            dockId: dock.id,
            habitatId: dock.habitatId,
            kind: "fishing",
            label: dock.label,
            x: dock.x,
            y: dock.y,
            distance,
            locked: false,
          },
        ]
      : [];
  });
  const local: NearbyWorldInteraction[] = input.area.interactions.flatMap((interaction) => {
    const distance = distanceTo(input.player, interaction);
    if (distance > interaction.radius) return [];
    const locked =
      interaction.requiredFlag !== undefined && !input.flags.has(interaction.requiredFlag);
    return [
      {
        id: interaction.id,
        interactionId: interaction.id,
        kind: interaction.kind,
        label: locked ? `${interaction.label} · speak with Olo first` : interaction.label,
        x: interaction.x,
        y: interaction.y,
        distance,
        locked,
      },
    ];
  });
  return [...portals, ...docks, ...local].sort(
    (left, right) =>
      INTERACTION_PRIORITY[left.kind] - INTERACTION_PRIORITY[right.kind] ||
      left.distance - right.distance ||
      left.id.localeCompare(right.id),
  );
}

export function nearestWorldInteraction(input: {
  readonly area: AreaDefinition;
  readonly player: WorldPoint;
  readonly flags: ReadonlySet<string>;
}): NearbyWorldInteraction | null {
  return listNearbyInteractions(input)[0] ?? null;
}
