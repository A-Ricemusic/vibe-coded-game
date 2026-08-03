// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { worldEvents } from "./game/world/worldEvents";
import type { WorldPosition } from "./world";
import { App } from "./App";

type UpdateLocationArgs = { readonly expectedLocationRevision: number };
type EnterPortalArgs = {
  readonly transitionId: string;
  readonly fromAreaId: string;
  readonly portalId: string;
  readonly worldRevision: number;
};
type InteractionArgs = { readonly interactionId: string };

const mocks = vi.hoisted(() => {
  const save = {
    _id: "save-id",
    _creationTime: 1,
    playerKey: "app-test-player",
    schemaVersion: 2,
    revision: 0,
    day: 3,
    stamina: 8,
    coins: 31,
    player: { x: 384, y: 320, facing: "down" as const },
    inventory: [],
    plots: [],
    beaconRelit: false,
    currentAreaId: "mosslight_terrace" as const,
    currentSpawnId: "terrace_home",
    worldRevision: 4,
    updatedAt: 1,
  };
  const world = {
    initialized: true,
    areaId: "mosslight_terrace" as
      | "mosslight_terrace"
      | "reedwake_crossing"
      | "siltglass_conservatory",
    spawnId: "terrace_home",
    worldRevision: 4,
    locationRevision: 2,
    position: { x: 384, y: 320, facing: "down" as const },
    unlockedAreaIds: ["mosslight_terrace", "reedwake_crossing"] as const,
    progressFlags: [] as readonly ("met_olo" | "glassway_marker_tuned")[],
  };
  const updateLocation = vi.fn(async (_args: UpdateLocationArgs) => ({
    areaId: "mosslight_terrace" as const,
    worldRevision: 4,
    locationRevision: 3,
    position: { x: 400, y: 320, facing: "right" as const },
  }));
  return {
    save,
    world,
    updateLocation,
    ensureSave: vi.fn(async () => "save-id"),
    ensureWorld: vi.fn(async () => world),
    enterPortal: vi.fn(async (_args: EnterPortalArgs) => ({
      areaId: "reedwake_crossing" as const,
      spawnId: "reedwake_west",
      worldRevision: 5,
      position: { x: 116, y: 512, facing: "right" as const },
    })),
    performInteraction: vi.fn(async (_args: InteractionArgs) => ({
      interactionId: "olo_intro" as const,
      status: "completed" as const,
      unlockedAreaId: null,
    })),
    fishingMutation: vi.fn(async () => null),
  };
});

vi.mock("../convex/_generated/api", () => ({
  api: {
    saves: { load: "saves.load", ensure: "saves.ensure" },
    world: {
      getState: "world.getState",
      ensureState: "world.ensureState",
      updateLocation: "world.updateLocation",
      enterPortal: "world.enterPortal",
      performInteraction: "world.performInteraction",
    },
    fishing: {
      getContext: "fishing.getContext",
      startFishing: "fishing.startFishing",
      completeFishing: "fishing.completeFishing",
      abandonAttempt: "fishing.abandonAttempt",
      recoverOpenAttempt: "fishing.recoverOpenAttempt",
      setComfort: "fishing.setComfort",
    },
  },
}));

vi.mock("convex/react", () => ({
  useQuery: (reference: unknown) => {
    if (reference === "saves.load") return mocks.save;
    if (reference === "world.getState") return mocks.world;
    if (reference === "fishing.getContext") return undefined;
    return undefined;
  },
  useMutation: (reference: unknown) => {
    if (reference === "saves.ensure") return mocks.ensureSave;
    if (reference === "world.ensureState") return mocks.ensureWorld;
    if (reference === "world.updateLocation") return mocks.updateLocation;
    if (reference === "world.enterPortal") return mocks.enterPortal;
    if (reference === "world.performInteraction") return mocks.performInteraction;
    return mocks.fishingMutation;
  },
}));

vi.mock("./game/GameCanvas", () => ({
  GameCanvas: ({ initialAreaId }: { readonly initialAreaId?: string }) => (
    <div data-initial-area={initialAreaId} data-testid="world-canvas" />
  ),
}));

vi.mock("./game/fishing/FishingOverlay", () => ({
  FishingOverlay: ({ dock }: { readonly dock: { readonly habitatId: string } }) => (
    <div data-habitat-id={dock.habitatId} data-testid="fishing-overlay" />
  ),
}));

describe("App living-world integration", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("mosslight.playerKey", "app-test-player");
    worldEvents.clearTransientState();
    mocks.updateLocation.mockClear();
    mocks.enterPortal.mockReset();
    mocks.enterPortal.mockResolvedValue({
      areaId: "reedwake_crossing",
      spawnId: "reedwake_west",
      worldRevision: 5,
      position: { x: 116, y: 512, facing: "right" },
    });
    mocks.performInteraction.mockClear();
    mocks.world.areaId = "mosslight_terrace";
    mocks.world.worldRevision = 4;
    mocks.world.locationRevision = 2;
    mocks.updateLocation.mockResolvedValue({
      areaId: "mosslight_terrace",
      worldRevision: 4,
      locationRevision: 3,
      position: { x: 400, y: 320, facing: "right" },
    });
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: () => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("renders the durable region, exact habitat, objective, and Wayfinder states", () => {
    render(<App />);

    expect(screen.getByRole("heading", { name: "Mosslight Terrace" })).toBeTruthy();
    expect(screen.getByTestId("world-canvas").dataset.initialArea).toBe("mosslight_terrace");
    expect(screen.getByTestId("fishing-overlay").dataset.habitatId).toBe("terrace_pond");
    expect(screen.getByText("The east Reedgate")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /open wayfinder/i }));
    expect(screen.getByRole("dialog", { name: /wayfinder map/i })).toBeTruthy();
    expect(
      document.querySelector<HTMLElement>('[data-area-id="siltglass_conservatory"]')?.dataset
        .areaState,
    ).toBe("locked");
  });

  it("flushes and resolves semantic travel with an idempotency key", async () => {
    render(<App />);
    const resolutions: WorldPosition[] = [];
    const correlations: string[] = [];
    const onResolved = (resolution: {
      readonly requestId: string;
      readonly sourceAreaId: string;
      readonly portalId: string;
      readonly position?: WorldPosition;
    }) => {
      if (resolution.position) resolutions.push(resolution.position);
      correlations.push(
        `${resolution.requestId}:${resolution.sourceAreaId}:${resolution.portalId}`,
      );
    };
    worldEvents.on("travelResolved", onResolved);

    await act(async () => {
      worldEvents.emit("travelRequested", {
        requestId: "scene-request-1",
        sourceAreaId: "mosslight_terrace",
        portalId: "terrace_to_reedwake",
      });
    });
    await waitFor(() => expect(mocks.enterPortal).toHaveBeenCalledOnce());

    expect(mocks.enterPortal).toHaveBeenCalledWith(
      expect.objectContaining({
        fromAreaId: "mosslight_terrace",
        portalId: "terrace_to_reedwake",
        worldRevision: 4,
      }),
    );
    const transitionId = mocks.enterPortal.mock.calls[0]?.[0].transitionId;
    expect(transitionId).toMatch(/^[0-9a-f-]{8,}$/i);
    expect(resolutions).toEqual([{ areaId: "reedwake_crossing", x: 116, y: 512, facing: "right" }]);
    expect(correlations).toEqual(["scene-request-1:mosslight_terrace:terrace_to_reedwake"]);
    expect(document.querySelector(".play-area")?.getAttribute("data-world-area-id")).toBe(
      "reedwake_crossing",
    );
    worldEvents.off("travelResolved", onResolved);
  });

  it("retries terminal travel failure through shared Interact instead of bypassing the scene", async () => {
    mocks.enterPortal.mockRejectedValueOnce(new Error("Wayfinder offline"));
    const mobileActions: boolean[] = [];
    const onMobile = (input: { readonly interactPressed: boolean }) => {
      mobileActions.push(input.interactPressed);
    };
    worldEvents.on("mobileInput", onMobile);
    render(<App />);

    await act(async () => {
      worldEvents.emit("travelRequested", {
        requestId: "scene-failed-1",
        sourceAreaId: "mosslight_terrace",
        portalId: "terrace_to_reedwake",
      });
    });
    expect(await screen.findByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /try path again/i }));
    await act(async () => undefined);

    expect(mobileActions).toContain(true);
    expect(mocks.enterPortal).toHaveBeenCalledOnce();
    await act(async () => {
      worldEvents.emit("travelRequested", {
        requestId: "scene-failed-2",
        sourceAreaId: "mosslight_terrace",
        portalId: "terrace_to_reedwake",
      });
    });
    await waitFor(() => expect(mocks.enterPortal).toHaveBeenCalledTimes(2));
    expect(mocks.enterPortal.mock.calls[1]?.[0].transitionId).toBe(
      mocks.enterPortal.mock.calls[0]?.[0].transitionId,
    );
    worldEvents.off("mobileInput", onMobile);
  });

  it("serializes position writes against the latest successful location revision", async () => {
    vi.useFakeTimers();
    mocks.updateLocation
      .mockResolvedValueOnce({
        areaId: "mosslight_terrace",
        worldRevision: 4,
        locationRevision: 3,
        position: { x: 410, y: 320, facing: "right" },
      })
      .mockResolvedValueOnce({
        areaId: "mosslight_terrace",
        worldRevision: 4,
        locationRevision: 4,
        position: { x: 430, y: 320, facing: "right" },
      });
    render(<App />);

    act(() => {
      worldEvents.emit("positionChanged", {
        areaId: "mosslight_terrace",
        x: 410,
        y: 320,
        facing: "right",
      });
    });
    await act(() => vi.advanceTimersByTimeAsync(500));
    act(() => {
      worldEvents.emit("positionChanged", {
        areaId: "mosslight_terrace",
        x: 430,
        y: 320,
        facing: "right",
      });
    });
    await act(() => vi.advanceTimersByTimeAsync(500));

    expect(mocks.updateLocation.mock.calls[0]?.[0].expectedLocationRevision).toBe(2);
    expect(mocks.updateLocation.mock.calls[1]?.[0].expectedLocationRevision).toBe(3);
  });

  it("keeps ambient inspections local instead of fabricating durable calls", async () => {
    render(<App />);
    await act(async () => {
      worldEvents.emit("interactionRequested", {
        areaId: "mosslight_terrace",
        interactionId: "terrace_beacon",
      });
    });
    expect(mocks.performInteraction).not.toHaveBeenCalled();
    expect(screen.getByText(/old beacon hums softly/i)).toBeTruthy();
  });

  it("sends exact durable Olo interactions and publishes their scene flag", async () => {
    mocks.world.areaId = "reedwake_crossing";
    const flags: (readonly string[])[] = [];
    const onFlags = (next: readonly string[]) => flags.push(next);
    worldEvents.on("progressFlagsChanged", onFlags);
    render(<App />);

    await act(async () => {
      worldEvents.emit("interactionRequested", {
        areaId: "reedwake_crossing",
        interactionId: "olo_intro",
      });
    });
    expect(mocks.performInteraction).toHaveBeenCalledWith(
      expect.objectContaining({ interactionId: "olo_intro" }),
    );
    expect(flags.some((next) => next.includes("olo_intro"))).toBe(true);
    worldEvents.off("progressFlagsChanged", onFlags);
  });
});
