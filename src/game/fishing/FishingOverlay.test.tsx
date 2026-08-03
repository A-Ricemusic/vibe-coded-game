// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FISH_CATALOG, generateEncounterPhrase } from "../../fishing";
import { gameEvents } from "../events";
import { worldEvents } from "../world/worldEvents";
import {
  FishingOverlay,
  type FishingContext,
  type FishingDockTarget,
  type FishingGateway,
} from "./FishingOverlay";
import { loadFishingSession } from "./session";

const ignoreSnapshot = () => undefined;
const TERRACE_DOCK = {
  areaId: "mosslight_terrace",
  dockId: "terrace_pond_dock",
  habitatId: "terrace_pond",
  label: "Terrace Pond",
  x: 952,
  y: 590,
} as const;

function pendingGateway() {
  const startFishing = vi.fn<FishingGateway["startFishing"]>(
    () => new Promise<never>(() => undefined),
  );
  return {
    startFishing,
    completeFishing: vi.fn(() => new Promise<never>(() => undefined)),
    abandonAttempt: vi.fn(() => Promise.resolve({ status: "abandoned" })),
    recoverOpenAttempt: vi.fn<FishingGateway["recoverOpenAttempt"]>(() => Promise.resolve(null)),
    setComfort: vi.fn(async () => ({
      rodFrameId: "reed_frame",
      lineId: "soft_braid",
      lureId: "driftmote",
      assistPreset: "gentle" as const,
      ownedGearIds: [],
      baitItemId: "starter_bait",
      baitQuantity: 20,
      encounterOrdinal: 0,
      timeBand: "day" as const,
      weather: "clear" as const,
      tide: "low" as const,
      catalogVersion: 1,
    })),
  } satisfies FishingGateway;
}

function resolvedGateway(biteDelayMs = 1_000) {
  const fish = FISH_CATALOG[0];
  if (!fish) throw new Error("Fishing catalog is empty");
  const startFishing = vi.fn<FishingGateway["startFishing"]>(async (args) => ({
    attemptId: args.attemptId,
    speciesId: fish.id,
    seed: "component-test-seed",
    contentVersion: 1,
    biteDelayMs,
    difficulty: fish.difficulty,
    rarity: fish.rarity,
    phraseCap: fish.phraseCap,
    status: "open" as const,
    expiresAt: Date.now() + 60_000,
    reservationState: "reserved" as const,
  }));
  const recoverOpenAttempt = vi.fn<FishingGateway["recoverOpenAttempt"]>(() =>
    Promise.resolve(null),
  );
  return {
    startFishing,
    completeFishing: vi.fn(() => new Promise<never>(() => undefined)),
    abandonAttempt: vi.fn(() => Promise.resolve({ status: "abandoned" })),
    recoverOpenAttempt,
    setComfort: vi.fn(async () => ({
      rodFrameId: "reed_frame",
      lineId: "soft_braid",
      lureId: "driftmote",
      assistPreset: "gentle" as const,
      ownedGearIds: [],
      baitItemId: "starter_bait",
      baitQuantity: 20,
      encounterOrdinal: 0,
      timeBand: "day" as const,
      weather: "clear" as const,
      tide: "low" as const,
      catalogVersion: 1,
    })),
  } satisfies FishingGateway;
}

function renderOverlay(
  gateway: FishingGateway,
  context: FishingContext = idleContext(),
  dock: FishingDockTarget = TERRACE_DOCK,
) {
  return render(
    <FishingOverlay
      playerKey="browser-player"
      day={1}
      gateway={gateway}
      collection={undefined}
      context={context}
      dock={dock}
      onSnapshot={ignoreSnapshot}
    />,
  );
}

function recoveryContext(): FishingContext {
  const fish = FISH_CATALOG[0];
  if (!fish) throw new Error("Fishing catalog is empty");
  return {
    day: 1,
    profile: {
      rodFrameId: "reed_frame",
      lineId: "soft_braid",
      lureId: "driftmote",
      assistPreset: "gentle",
      ownedGearIds: [],
      baitItemId: "starter_bait",
      baitQuantity: 19,
      encounterOrdinal: 1,
      timeBand: "day",
      weather: "clear",
      tide: "low",
      catalogVersion: 1,
    },
    habitat: {
      habitatId: "terrace_pond",
      favor: 0,
      commonMissStreak: 0,
      unusualMissStreak: 0,
      rareMissStreak: 0,
      wonderMissStreak: 0,
      wonderPity: 0,
      recentSpeciesIds: [],
      restorationStage: 0,
    },
    collection: {
      catalogSpecies: 324,
      discoveredSpecies: 0,
      totalCaught: 0,
      totalReleased: 0,
      totalEscaped: 0,
      wonderPhotographed: 0,
      keptQuantity: 0,
    },
    activeAttempt: {
      attemptId: "recovery-attempt-01",
      habitatId: "terrace_pond",
      invitation: "drift",
      speciesId: fish.id,
      seed: "recovery-seed",
      contentVersion: 1,
      biteDelayMs: 2_000,
      difficulty: fish.difficulty,
      rarity: fish.rarity,
      phraseCap: fish.phraseCap,
      status: "open",
      startedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
      reservationState: "reserved",
      completion: undefined,
    },
    recentAttempt: null,
  };
}

function idleContext(): FishingContext {
  return { ...recoveryContext(), activeAttempt: null, recentAttempt: null };
}

async function enterInvitation(gateway: FishingGateway) {
  renderOverlay(gateway);
  await act(() => {
    gameEvents.emit("fishingEdgeChanged", { inRange: true });
  });
  fireEvent.click(screen.getByRole("button", { name: /listen to the pond/i }));
  fireEvent.keyDown(window, { code: "KeyA" });
  fireEvent.keyDown(window, { code: "Space" });
}

describe("FishingOverlay integration", () => {
  beforeEach(() => {
    localStorage.clear();
    worldEvents.clearTransientState();
    gameEvents.emit("fishingEdgeChanged", { inRange: false });
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: () => [],
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("supports keyboard selection and exposes real radio semantics", async () => {
    const gateway = pendingGateway();
    renderOverlay(gateway);
    await act(() => {
      gameEvents.emit("fishingEdgeChanged", { inRange: true });
    });
    fireEvent.click(screen.getByRole("button", { name: /listen to the pond/i }));

    expect(screen.getByRole("radio", { name: /mid/i }).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(window, { code: "KeyA" });
    expect(screen.getByRole("radio", { name: /near/i }).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(window, { code: "Space" });
    expect(screen.getByRole("radiogroup", { name: /invitation motion/i })).toBeTruthy();
    fireEvent.keyDown(window, { code: "KeyD" });
    expect(screen.getByRole("radio", { name: /skim/i }).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(window, { code: "Space" });
    await act(async () => undefined);

    expect(gateway.startFishing).toHaveBeenCalledOnce();
    expect(gateway.startFishing).toHaveBeenCalledWith(
      expect.objectContaining({ invitation: "skim", habitatId: "terrace_pond" }),
    );
  });

  it("starts an encounter with the exact active world dock habitat", async () => {
    const gateway = pendingGateway();
    const reedDock = {
      areaId: "reedwake_crossing",
      dockId: "reed_channels_dock",
      habitatId: "reed_channels",
      label: "Reed Channels",
      x: 372,
      y: 414,
    } as const;
    renderOverlay(gateway, idleContext(), reedDock);
    await act(() => {
      worldEvents.emit("fishingEdgeChanged", { ...reedDock, inRange: true });
    });
    fireEvent.click(screen.getByRole("button", { name: /listen to the pond/i }));
    fireEvent.keyDown(window, { code: "Space" });
    fireEvent.keyDown(window, { code: "Space" });
    await act(async () => undefined);

    expect(gateway.startFishing).toHaveBeenCalledWith(
      expect.objectContaining({ habitatId: "reed_channels" }),
    );
    expect(screen.getByRole("dialog").dataset.fishingHabitatId).toBe("reed_channels");
  });

  it("restores a dock-proximity event emitted before the overlay subscribes", () => {
    gameEvents.emit("fishingEdgeChanged", { inRange: true });
    renderOverlay(pendingGateway());

    expect(screen.getByRole("button", { name: /listen to the pond/i })).toBeTruthy();
  });

  it("waits eight seconds before slow-state retry and reuses the attempt id", async () => {
    vi.useFakeTimers();
    const gateway = pendingGateway();
    await enterInvitation(gateway);
    fireEvent.keyDown(window, { code: "Space" });
    await act(async () => undefined);
    expect(gateway.startFishing).toHaveBeenCalledOnce();
    const firstArgs = gateway.startFishing.mock.calls[0]?.[0];

    await act(() => vi.advanceTimersByTimeAsync(8_000));
    expect(screen.getByText(/current is slow/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /retry safely/i }));
    await act(() => vi.advanceTimersByTimeAsync(500));

    expect(gateway.startFishing).toHaveBeenCalledTimes(2);
    expect(gateway.startFishing.mock.calls[1]?.[0].attemptId).toBe(firstArgs?.attemptId);
  });

  it("cancels a requested encounter through the idempotent abandon path", async () => {
    const gateway = pendingGateway();
    await enterInvitation(gateway);
    fireEvent.keyDown(window, { code: "Space" });
    await act(async () => undefined);
    const attemptId = gateway.startFishing.mock.calls[0]?.[0].attemptId;
    fireEvent.keyDown(window, { code: "Escape" });

    await act(async () => undefined);
    expect(gateway.abandonAttempt).toHaveBeenCalledWith({
      playerKey: "browser-player",
      attemptId,
    });
  });

  it("freezes a partially elapsed bite timer on blur and resumes the remainder", async () => {
    vi.useFakeTimers();
    const gateway = resolvedGateway();
    await enterInvitation(gateway);
    fireEvent.keyDown(window, { code: "Space" });
    await act(async () => undefined);
    expect(screen.getByText(/watch the water/i)).toBeTruthy();

    await act(() => vi.advanceTimersByTimeAsync(500));
    fireEvent.blur(window);
    expect(screen.getByRole("heading", { name: /rippleweave paused/i })).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(screen.queryByText(/a ripple answers/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    await act(() => vi.advanceTimersByTimeAsync(610));
    expect(screen.queryByText(/a ripple answers/i)).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(2));
    expect(screen.getByText(/a ripple answers/i)).toBeTruthy();
  });

  it("excludes a pause between echo taps from the scored interval", async () => {
    vi.useFakeTimers();
    const gateway = resolvedGateway();
    const fish = FISH_CATALOG[0];
    if (!fish) throw new Error("Fishing catalog is empty");
    const phrase = generateEncounterPhrase(fish, 0, "component-test-seed");
    const speed = 0.9;

    await enterInvitation(gateway);
    fireEvent.keyDown(window, { code: "Space" });
    await act(async () => undefined);

    await act(() => vi.advanceTimersByTimeAsync(Math.ceil(1_000 / speed) + 1));
    fireEvent.click(screen.getByRole("button", { name: /hook · space/i }));
    await act(() => vi.advanceTimersByTimeAsync(Math.ceil(900 / speed) + 1));
    for (const intervalMs of phrase.beatIntervalsMs) {
      // Each timer step drives the UI into the state required by the next authored beat.
      // oxlint-disable-next-line no-await-in-loop
      await act(() => vi.advanceTimersByTimeAsync(Math.ceil(intervalMs / speed) + 1));
    }
    await act(() => vi.advanceTimersByTimeAsync(Math.ceil(350 / speed) + 1));
    expect(screen.getByRole("heading", { name: /echo its rhythm/i })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /echo beat · space/i }));
    fireEvent.blur(window);
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));

    for (const intervalMs of phrase.beatIntervalsMs) {
      // Echo taps must remain sequential so the pause-aware interval calculation is exercised.
      // oxlint-disable-next-line no-await-in-loop
      await act(() => vi.advanceTimersByTimeAsync(Math.ceil(intervalMs / speed)));
      fireEvent.click(screen.getByRole("button", { name: /echo beat · space/i }));
    }
    await act(async () => undefined);

    const session = loadFishingSession(localStorage, "browser-player");
    expect(session?.mode).toBe("active");
    if (!session || session.mode !== "active") throw new Error("Missing active fishing session");
    expect(session.phrases).toHaveLength(1);
    expect(session.phrases[0]?.tapIntervalsMs[0]).toBeCloseTo(phrase.beatIntervalsMs[0] ?? 0, -1);
    expect(session.phrases[0]?.tapIntervalsMs[0]).toBeLessThan(5_000);
  });

  it("restores focus after a modal encounter closes and removes world listeners", async () => {
    const gateway = pendingGateway();
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    const rendered = renderOverlay(gateway);
    await act(() => {
      gameEvents.emit("fishingEdgeChanged", { inRange: true });
    });
    fireEvent.click(screen.getByRole("button", { name: /listen to the pond/i }));
    fireEvent.keyDown(window, { code: "Escape" });
    expect(document.activeElement).toBe(outside);

    rendered.unmount();
    expect(() => gameEvents.emit("fishingEdgeChanged", { inRange: false })).not.toThrow();
    outside.remove();
  });

  it("reconciles and restores an open Convex attempt after reload", async () => {
    const context = recoveryContext();
    const gateway = resolvedGateway(2_000);
    gateway.recoverOpenAttempt.mockResolvedValue(context.activeAttempt);
    localStorage.setItem(
      "mosslight.fishing-session.v1:browser-player",
      JSON.stringify({
        version: 1,
        mode: "active",
        attemptId: "recovery-attempt-01",
        invitation: "drift",
        speciesId: context.activeAttempt?.speciesId,
        seed: "recovery-seed",
        biteDelayMs: 2_000,
        activeDurationMs: 42_000,
        phrases: [{ phraseIndex: 0, tapIntervalsMs: [600], alignmentPermille: 900 }],
      }),
    );
    renderOverlay(gateway, context);

    await act(async () => undefined);
    expect(gateway.recoverOpenAttempt).toHaveBeenCalledWith({ playerKey: "browser-player" });
    expect(screen.getByRole("heading", { name: /watch the water/i })).toBeTruthy();
    const recoveredSession = loadFishingSession(localStorage, "browser-player");
    expect(recoveredSession).toMatchObject({
      mode: "active",
      attemptId: "recovery-attempt-01",
      phrases: [],
    });
    expect(
      recoveredSession?.mode === "active" && recoveredSession.activeDurationMs,
    ).toBeGreaterThanOrEqual(42_000);
    expect(recoveredSession?.mode === "active" && recoveredSession.activeDurationMs).toBeLessThan(
      42_100,
    );
  });

  it("blocks replacement casts and retries a transient recovery failure with backoff", async () => {
    vi.useFakeTimers();
    const context = recoveryContext();
    const gateway = resolvedGateway(2_000);
    gateway.recoverOpenAttempt
      .mockRejectedValueOnce(new Error("temporary recovery outage"))
      .mockResolvedValue(context.activeAttempt);
    renderOverlay(gateway, context);

    await act(async () => undefined);
    expect(screen.queryByRole("button", { name: /listen to the pond/i })).toBeNull();
    expect(screen.getByText(/temporary recovery outage/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /retry safely/i }));
    await act(() => vi.advanceTimersByTimeAsync(500));

    expect(gateway.recoverOpenAttempt).toHaveBeenCalledTimes(2);
    expect(gateway.startFishing).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: /watch the water/i })).toBeTruthy();
  });

  it("hydrates durable comfort and keeps active scoring rules pinned when comfort changes", async () => {
    const context = idleContext();
    context.profile.assistPreset = "story";
    const gateway = resolvedGateway();
    renderOverlay(gateway, context);
    await act(() => {
      gameEvents.emit("fishingEdgeChanged", { inRange: true });
    });
    fireEvent.click(screen.getByRole("button", { name: /listen to the pond/i }));
    const preset = screen.getByRole("combobox", { name: /challenge preset/i });
    expect((preset as HTMLSelectElement).value).toBe("story");

    fireEvent.keyDown(window, { code: "Space" });
    fireEvent.keyDown(window, { code: "Space" });
    await act(async () => undefined);
    const oneButton = screen.getByRole("checkbox", { name: /one-button assist/i });
    expect(preset.hasAttribute("disabled")).toBe(false);
    expect(oneButton.hasAttribute("disabled")).toBe(false);
    fireEvent.change(preset, { target: { value: "brisk" } });
    fireEvent.click(oneButton);
    await act(async () => undefined);

    expect((preset as HTMLSelectElement).value).toBe("brisk");
    expect((oneButton as HTMLInputElement).checked).toBe(true);
    const session = loadFishingSession(localStorage, "browser-player");
    expect(session?.mode).toBe("active");
    if (!session || session.mode !== "active") throw new Error("Missing active fishing session");
    expect(session.rulesPresetId).toBe("story");
  });
});
