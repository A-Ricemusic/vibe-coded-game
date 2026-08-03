import type { Facing } from "../events";

export type WorldObservabilitySnapshot = {
  readonly areaId: string;
  readonly interactionId: string;
  readonly interactionKind: string;
  readonly dockId: string;
  readonly habitatId: string;
  readonly pendingPortalId: string;
  readonly pendingRequestId: string;
  readonly mapOpen: boolean;
  readonly wildlifeCount: number;
  readonly sleepingWildlifeCount: number;
  readonly player?: { readonly x: number; readonly y: number; readonly facing: Facing };
};

export function writeWorldObservability(
  dataset: DOMStringMap,
  snapshot: WorldObservabilitySnapshot,
) {
  dataset.worldAreaId = snapshot.areaId;
  dataset.worldInteractionId = snapshot.interactionId;
  dataset.worldInteractionKind = snapshot.interactionKind;
  dataset.worldDockId = snapshot.dockId;
  dataset.worldHabitatId = snapshot.habitatId;
  dataset.worldPendingPortalId = snapshot.pendingPortalId;
  dataset.worldPendingRequestId = snapshot.pendingRequestId;
  dataset.worldMapOpen = String(snapshot.mapOpen);
  dataset.worldWildlifeCount = String(snapshot.wildlifeCount);
  dataset.worldSleepingWildlifeCount = String(snapshot.sleepingWildlifeCount);
  if (snapshot.player) {
    dataset.playerX = String(Math.round(snapshot.player.x));
    dataset.playerY = String(Math.round(snapshot.player.y));
    dataset.playerFacing = snapshot.player.facing;
  }
}
