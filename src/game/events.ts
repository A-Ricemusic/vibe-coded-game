export type Facing = "up" | "down" | "left" | "right";

export type PlayerPosition = {
  x: number;
  y: number;
  facing: Facing;
};

type GameEventMap = {
  playerPosition: PlayerPosition;
};

type Listener<T> = (payload: T) => void;

class TypedGameEvents {
  private listeners = new Map<keyof GameEventMap, Set<Listener<never>>>();

  on<K extends keyof GameEventMap>(event: K, listener: Listener<GameEventMap[K]>) {
    const listeners = this.listeners.get(event) ?? new Set();
    listeners.add(listener as Listener<never>);
    this.listeners.set(event, listeners);
  }

  off<K extends keyof GameEventMap>(event: K, listener: Listener<GameEventMap[K]>) {
    this.listeners.get(event)?.delete(listener as Listener<never>);
  }

  emit<K extends keyof GameEventMap>(event: K, payload: GameEventMap[K]) {
    this.listeners.get(event)?.forEach((listener) => listener(payload as never));
  }
}

export const gameEvents = new TypedGameEvents();
