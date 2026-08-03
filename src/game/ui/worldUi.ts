import { worldEvents } from "../world/worldEvents";

export type MobileDirection = "up" | "down" | "left" | "right";

const heldDirections = new Set<MobileDirection>();

function directionAxis(negative: MobileDirection, positive: MobileDirection): number {
  return Number(heldDirections.has(positive)) - Number(heldDirections.has(negative));
}

function emitMobileInput(interactPressed = false, mapPressed = false) {
  worldEvents.emit("mobileInput", {
    horizontal: directionAxis("left", "right"),
    vertical: directionAxis("up", "down"),
    interactPressed,
    mapPressed,
  });
}

export function setMobileDirection(direction: MobileDirection, pressed: boolean) {
  if (pressed) heldDirections.add(direction);
  else heldDirections.delete(direction);
  emitMobileInput();
}

export function pulseMobileAction(action: "interact" | "map") {
  emitMobileInput(action === "interact", action === "map");
  window.queueMicrotask(() => emitMobileInput());
}

export function releaseMobileInput() {
  heldDirections.clear();
  emitMobileInput();
}
