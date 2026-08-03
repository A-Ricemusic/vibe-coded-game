import type { PlayableAreaId } from "../../world";
import type { WorldTravelFailure, WorldTravelRequest, WorldTravelResolution } from "./worldEvents";

export class WorldTravelCoordinator {
  private sequence = 0;
  private activeRequest: WorldTravelRequest | null = null;

  constructor(private readonly sessionId = allocateWorldTravelSessionId()) {}

  begin(sourceAreaId: PlayableAreaId, portalId: string): WorldTravelRequest | null {
    if (this.activeRequest) return null;
    this.sequence += 1;
    this.activeRequest = {
      sourceAreaId,
      portalId,
      requestId: `world-travel-${this.sessionId}-${this.sequence}`,
    };
    return this.activeRequest;
  }

  acceptResolution(resolution: WorldTravelResolution): boolean {
    if (!this.matches(resolution)) return false;
    this.activeRequest = null;
    return true;
  }

  acceptFailure(failure: WorldTravelFailure): boolean {
    if (!this.matches(failure)) return false;
    this.activeRequest = null;
    return true;
  }

  clear() {
    this.activeRequest = null;
  }

  get pending(): WorldTravelRequest | null {
    return this.activeRequest;
  }

  get locked(): boolean {
    return this.activeRequest !== null;
  }

  private matches(response: WorldTravelRequest): boolean {
    return (
      response.requestId === this.activeRequest?.requestId &&
      response.sourceAreaId === this.activeRequest.sourceAreaId &&
      response.portalId === this.activeRequest.portalId
    );
  }
}

let nextWorldTravelSession = 0;

export function allocateWorldTravelSessionId(): string {
  nextWorldTravelSession += 1;
  return nextWorldTravelSession.toString(36);
}
