import type { HabitatId } from "../../fishing";
import type { NearbyWorldInteraction, PlayableAreaId, WorldPosition } from "../../world";

export type FishingEdgeState = {
  readonly inRange: boolean;
  readonly areaId: PlayableAreaId;
  readonly dockId: string;
  readonly habitatId: HabitatId;
};

export type MobileWorldInput = {
  readonly horizontal: number;
  readonly vertical: number;
  readonly interactPressed: boolean;
  readonly mapPressed: boolean;
};

export type WorldTravelRequest = {
  readonly requestId: string;
  readonly sourceAreaId: PlayableAreaId;
  readonly portalId: string;
};

export type WorldTravelResolution = WorldTravelRequest & {
  readonly areaId: PlayableAreaId;
  readonly spawnId: string;
  readonly position?: WorldPosition;
  readonly flags?: readonly string[];
};

export type WorldTravelFailure = WorldTravelRequest & {
  readonly message: string;
};

type WorldEventMap = {
  positionChanged: WorldPosition;
  nearbyInteractionChanged: NearbyWorldInteraction | null;
  travelRequested: WorldTravelRequest;
  travelResolved: WorldTravelResolution;
  travelFailed: WorldTravelFailure;
  fishingEdgeChanged: FishingEdgeState | null;
  fishingRequested: Omit<FishingEdgeState, "inRange">;
  interactionRequested: { readonly areaId: PlayableAreaId; readonly interactionId: string };
  progressFlagsChanged: readonly string[];
  mapRequested: { readonly areaId: PlayableAreaId; readonly atTravelNode: boolean };
  mapVisibilityChanged: boolean;
  mobileInput: MobileWorldInput;
  reducedMotionChanged: boolean;
};

type Listener<T> = (payload: T) => void;

class TypedWorldEvents {
  private listeners = new Map<keyof WorldEventMap, Set<Listener<never>>>();
  private fishingEdgeState: FishingEdgeState | null = null;
  private nearbyInteraction: NearbyWorldInteraction | null = null;

  on<K extends keyof WorldEventMap>(event: K, listener: Listener<WorldEventMap[K]>) {
    const listeners = this.listeners.get(event) ?? new Set();
    listeners.add(listener as Listener<never>);
    this.listeners.set(event, listeners);
  }

  off<K extends keyof WorldEventMap>(event: K, listener: Listener<WorldEventMap[K]>) {
    this.listeners.get(event)?.delete(listener as Listener<never>);
  }

  emit<K extends keyof WorldEventMap>(event: K, payload: WorldEventMap[K]) {
    if (event === "fishingEdgeChanged") this.fishingEdgeState = payload as FishingEdgeState | null;
    if (event === "nearbyInteractionChanged") {
      this.nearbyInteraction = payload as NearbyWorldInteraction | null;
    }
    this.listeners.get(event)?.forEach((listener) => listener(payload as never));
  }

  getFishingEdgeState(): FishingEdgeState | null {
    return this.fishingEdgeState;
  }

  getNearbyInteraction(): NearbyWorldInteraction | null {
    return this.nearbyInteraction;
  }

  clearTransientState() {
    this.fishingEdgeState = null;
    this.nearbyInteraction = null;
  }

  listenerCount<K extends keyof WorldEventMap>(event: K): number {
    return this.listeners.get(event)?.size ?? 0;
  }
}

export const worldEvents = new TypedWorldEvents();
