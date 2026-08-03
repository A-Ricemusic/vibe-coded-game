export type Facing = "up" | "down" | "left" | "right";

export type PlayerPosition = {
  x: number;
  y: number;
  facing: Facing;
};

export type FishingWorldState = {
  active: boolean;
  castRange: "near" | "mid" | "far" | null;
  harmony: number;
  fray: number;
};

type GameEventMap = {
  playerPosition: PlayerPosition;
  fishingEdgeChanged: { inRange: boolean };
  fishingRequested: undefined;
  fishingWorldState: FishingWorldState;
};

type Listener<T> = (payload: T) => void;

class TypedGameEvents {
  private listeners = new Map<keyof GameEventMap, Set<Listener<never>>>();
  private fishingEdgeState: GameEventMap["fishingEdgeChanged"] | null = null;

  on<K extends keyof GameEventMap>(event: K, listener: Listener<GameEventMap[K]>) {
    const listeners = this.listeners.get(event) ?? new Set();
    listeners.add(listener as Listener<never>);
    this.listeners.set(event, listeners);
  }

  off<K extends keyof GameEventMap>(event: K, listener: Listener<GameEventMap[K]>) {
    this.listeners.get(event)?.delete(listener as Listener<never>);
  }

  emit<K extends keyof GameEventMap>(event: K, payload: GameEventMap[K]) {
    if (event === "fishingEdgeChanged") {
      this.fishingEdgeState = payload as GameEventMap["fishingEdgeChanged"];
    }
    this.listeners.get(event)?.forEach((listener) => listener(payload as never));
  }

  getFishingEdgeState() {
    return this.fishingEdgeState;
  }

  listenerCount<K extends keyof GameEventMap>(event: K): number {
    return this.listeners.get(event)?.size ?? 0;
  }
}

export const gameEvents = new TypedGameEvents();
