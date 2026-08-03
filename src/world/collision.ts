import type { Facing } from "../game/events";
import type { AreaDefinition, CollisionShape, WorldBounds, WorldPoint } from "./types";

export const PLAYER_COLLISION_RADIUS = 12;

export function calculateWorldMovement(input: {
  readonly horizontal: number;
  readonly vertical: number;
  readonly distance: number;
  readonly facing: Facing;
}): { readonly delta: WorldPoint; readonly facing: Facing } {
  if (
    !Number.isFinite(input.horizontal) ||
    !Number.isFinite(input.vertical) ||
    !Number.isFinite(input.distance) ||
    input.distance <= 0
  ) {
    return { delta: { x: 0, y: 0 }, facing: input.facing };
  }
  const length = Math.hypot(input.horizontal, input.vertical);
  if (length === 0) return { delta: { x: 0, y: 0 }, facing: input.facing };
  const horizontal = input.horizontal / length;
  const vertical = input.vertical / length;
  const facing: Facing =
    Math.abs(horizontal) > Math.abs(vertical)
      ? horizontal < 0
        ? "left"
        : "right"
      : vertical < 0
        ? "up"
        : "down";
  return {
    delta: { x: horizontal * input.distance, y: vertical * input.distance },
    facing,
  };
}

export function isPointInBounds(point: WorldPoint, bounds: WorldBounds, radius = 0): boolean {
  return (
    point.x - radius >= bounds.minX &&
    point.x + radius <= bounds.maxX &&
    point.y - radius >= bounds.minY &&
    point.y + radius <= bounds.maxY
  );
}

function circleIntersectsRect(
  point: WorldPoint,
  radius: number,
  shape: Extract<CollisionShape, { readonly kind: "rect" }>,
): boolean {
  const closestX = Math.max(shape.x, Math.min(point.x, shape.x + shape.width));
  const closestY = Math.max(shape.y, Math.min(point.y, shape.y + shape.height));
  return Math.hypot(point.x - closestX, point.y - closestY) < radius;
}

export function intersectsCollision(
  point: WorldPoint,
  radius: number,
  shape: CollisionShape,
): boolean {
  if (shape.kind === "rect") return circleIntersectsRect(point, radius, shape);
  return Math.hypot(point.x - shape.x, point.y - shape.y) < radius + shape.radius;
}

export function isWalkablePoint(
  area: Pick<AreaDefinition, "bounds" | "collisions">,
  point: WorldPoint,
  radius = PLAYER_COLLISION_RADIUS,
): boolean {
  return (
    isPointInBounds(point, area.bounds, radius) &&
    !area.collisions.some((shape) => intersectsCollision(point, radius, shape))
  );
}

export function resolveWorldMovement(input: {
  readonly area: Pick<AreaDefinition, "bounds" | "collisions">;
  readonly current: WorldPoint;
  readonly delta: WorldPoint;
  readonly radius?: number;
}): WorldPoint {
  const radius = input.radius ?? PLAYER_COLLISION_RADIUS;
  const xCandidate = { x: input.current.x + input.delta.x, y: input.current.y };
  const afterX = isWalkablePoint(input.area, xCandidate, radius) ? xCandidate : input.current;
  const yCandidate = { x: afterX.x, y: afterX.y + input.delta.y };
  return isWalkablePoint(input.area, yCandidate, radius) ? yCandidate : afterX;
}
