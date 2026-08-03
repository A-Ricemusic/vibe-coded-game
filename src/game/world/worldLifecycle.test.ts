// @vitest-environment happy-dom

import { describe, expect, it, vi } from "vitest";
import { createAreaResourceLifecycle } from "./rendering";
import { combineWorldDirection, readWorldGamepad } from "./input";
import { writeWorldObservability } from "./observability";
import { WorldTravelCoordinator } from "./travelLifecycle";
import { WILDLIFE_SILHOUETTE_BY_SPECIES } from "./wildlifeRendering";
import { worldEvents } from "./worldEvents";

describe("world travel lifecycle", () => {
  it("unlocks after a correlated failure and ignores stale or mismatched responses", () => {
    const travel = new WorldTravelCoordinator();
    const request = travel.begin("mosslight_terrace", "terrace_to_reedwake");
    expect(request).not.toBeNull();
    if (!request) return;
    expect(travel.locked).toBe(true);
    expect(travel.acceptFailure({ ...request, requestId: "stale", message: "Old failure" })).toBe(
      false,
    );
    expect(travel.locked).toBe(true);
    expect(travel.acceptFailure({ ...request, message: "Tide receded" })).toBe(true);
    expect(travel.locked).toBe(false);
  });

  it("accepts one exact resolution and rejects duplicates, stale ids, and semantic mismatches", () => {
    const travel = new WorldTravelCoordinator();
    const request = travel.begin("reedwake_crossing", "reedwake_to_siltglass");
    expect(request).not.toBeNull();
    if (!request) return;
    const resolution = {
      ...request,
      areaId: "siltglass_conservatory" as const,
      spawnId: "siltglass_from_reedwake",
    };
    expect(travel.acceptResolution({ ...resolution, portalId: "reedwake_to_terrace" })).toBe(false);
    expect(travel.acceptResolution(resolution)).toBe(true);
    expect(travel.acceptResolution(resolution)).toBe(false);
    const retry = travel.begin("reedwake_crossing", "reedwake_to_siltglass");
    expect(retry?.requestId).not.toBe(request.requestId);
    expect(travel.acceptResolution(resolution)).toBe(false);
  });

  it("cannot accept a prior scene's late response after a coordinator remount", () => {
    const oldScene = new WorldTravelCoordinator();
    const oldRequest = oldScene.begin("mosslight_terrace", "terrace_to_reedwake");
    const remountedScene = new WorldTravelCoordinator();
    const newRequest = remountedScene.begin("mosslight_terrace", "terrace_to_reedwake");
    expect(oldRequest).not.toBeNull();
    expect(newRequest).not.toBeNull();
    if (!oldRequest || !newRequest) return;
    expect(newRequest.requestId).not.toBe(oldRequest.requestId);
    const lateResolution = {
      ...oldRequest,
      areaId: "reedwake_crossing" as const,
      spawnId: "reedwake_from_terrace",
    };
    expect(remountedScene.acceptResolution(lateResolution)).toBe(false);
    expect(remountedScene.acceptFailure({ ...oldRequest, message: "Late failure" })).toBe(false);
    expect(remountedScene.pending).toEqual(newRequest);
    expect(
      new WorldTravelCoordinator("deterministic-test").begin(
        "mosslight_terrace",
        "terrace_to_reedwake",
      )?.requestId,
    ).toBe("world-travel-deterministic-test-1");
  });
});

describe("world input routes", () => {
  it("handles keyboard, gamepad edge presses, mobile direction, and lock suppression", () => {
    expect(
      readWorldGamepad(
        {
          axes: [0.6, 0],
          buttons: [true, false, false, false, false, false, false, false, false, true],
        },
        [],
      ),
    ).toEqual({ horizontal: 0.6, vertical: 0, interactPressed: true, mapPressed: true });
    expect(
      readWorldGamepad(
        {
          axes: [0, 0],
          buttons: [true, false, false, false, false, false, false, false, false, true],
        },
        [true, false, false, false, false, false, false, false, false, true],
      ),
    ).toMatchObject({ interactPressed: false, mapPressed: false });
    expect(
      combineWorldDirection(
        { horizontal: 1, vertical: 0 },
        { horizontal: 0.4, vertical: -0.3 },
        { horizontal: -0.2, vertical: 0.8 },
        false,
      ),
    ).toEqual({ horizontal: 1, vertical: 0.5 });
    expect(
      combineWorldDirection(
        { horizontal: 1, vertical: 1 },
        { horizontal: 0, vertical: 0 },
        { horizontal: 0, vertical: 0 },
        true,
      ),
    ).toEqual({ horizontal: 0, vertical: 0 });
  });
});

describe("area lifecycle and observability", () => {
  it("cleans every object and tween exactly once across repeated destroy calls", () => {
    const destroyA = vi.fn();
    const destroyB = vi.fn();
    const objects = [{ destroy: destroyA }, { destroy: destroyB }];
    const killTweens = vi.fn();
    const lifecycle = createAreaResourceLifecycle(objects, killTweens);
    lifecycle.destroy();
    lifecycle.destroy();
    expect(killTweens).toHaveBeenCalledOnce();
    expect(killTweens).toHaveBeenCalledWith(objects);
    expect(destroyA).toHaveBeenCalledOnce();
    expect(destroyB).toHaveBeenCalledOnce();
  });

  it("does not grow event listeners through repeated scene-style bind/unbind cycles", () => {
    const listener = () => undefined;
    const before = worldEvents.listenerCount("travelResolved");
    for (let index = 0; index < 20; index += 1) {
      worldEvents.on("travelResolved", listener);
      worldEvents.off("travelResolved", listener);
    }
    expect(worldEvents.listenerCount("travelResolved")).toBe(before);
  });

  it("writes the complete browser-observable world dataset", () => {
    const element = document.createElement("div");
    writeWorldObservability(element.dataset, {
      areaId: "reedwake_crossing",
      interactionId: "open_crossing_dock",
      interactionKind: "fishing",
      dockId: "open_crossing_dock",
      habitatId: "open_crossing",
      pendingPortalId: "reedwake_to_siltglass",
      pendingRequestId: "world-travel-4",
      mapOpen: false,
      wildlifeCount: 8,
      sleepingWildlifeCount: 5,
      player: { x: 315.7, y: 120.2, facing: "right" },
    });
    expect(element.dataset).toMatchObject({
      worldAreaId: "reedwake_crossing",
      worldInteractionId: "open_crossing_dock",
      worldInteractionKind: "fishing",
      worldDockId: "open_crossing_dock",
      worldHabitatId: "open_crossing",
      worldPendingPortalId: "reedwake_to_siltglass",
      worldPendingRequestId: "world-travel-4",
      worldMapOpen: "false",
      worldWildlifeCount: "8",
      worldSleepingWildlifeCount: "5",
      playerX: "316",
      playerY: "120",
      playerFacing: "right",
    });
  });

  it("exposes a distinct silhouette recipe for all nine species", () => {
    expect(Object.keys(WILDLIFE_SILHOUETTE_BY_SPECIES)).toHaveLength(9);
    expect(new Set(Object.values(WILDLIFE_SILHOUETTE_BY_SPECIES)).size).toBe(9);
  });
});
