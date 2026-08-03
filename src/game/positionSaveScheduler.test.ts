import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlayerPosition } from "./events";
import { createPositionSaveScheduler } from "./positionSaveScheduler";

afterEach(() => {
  vi.useRealTimers();
});

async function settleMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("createPositionSaveScheduler", () => {
  it("debounces stopped movement", async () => {
    vi.useFakeTimers();
    const saved: PlayerPosition[] = [];
    const scheduler = createPositionSaveScheduler({
      save: (position) => {
        saved.push(position);
      },
    });

    scheduler.push({ x: 100, y: 100, facing: "down" });
    vi.advanceTimersByTime(300);
    scheduler.push({ x: 140, y: 100, facing: "right" });
    vi.advanceTimersByTime(499);
    expect(saved).toEqual([]);

    vi.advanceTimersByTime(1);
    await settleMicrotasks();
    expect(saved).toEqual([{ x: 140, y: 100, facing: "right" }]);
  });

  it("checkpoints continuous movement at the bounded max wait", async () => {
    vi.useFakeTimers();
    const saved: PlayerPosition[] = [];
    const scheduler = createPositionSaveScheduler({
      save: (position) => {
        saved.push(position);
      },
    });

    scheduler.push({ x: 100, y: 100, facing: "right" });
    for (const x of [180, 260, 340, 420]) {
      vi.advanceTimersByTime(400);
      scheduler.push({ x, y: 100, facing: "right" });
    }
    vi.advanceTimersByTime(399);
    expect(saved).toEqual([]);

    vi.advanceTimersByTime(1);
    await settleMicrotasks();
    expect(saved).toEqual([{ x: 420, y: 100, facing: "right" }]);
  });

  it("flushes the latest position immediately without a later duplicate", async () => {
    vi.useFakeTimers();
    const saved: PlayerPosition[] = [];
    const scheduler = createPositionSaveScheduler({
      save: (position) => {
        saved.push(position);
      },
    });

    scheduler.push({ x: 240, y: 180, facing: "up" });
    await scheduler.flush();
    vi.advanceTimersByTime(2_000);

    expect(saved).toEqual([{ x: 240, y: 180, facing: "up" }]);
  });

  it("serializes writes so an older request cannot overwrite a newer position", async () => {
    vi.useFakeTimers();
    const saved: PlayerPosition[] = [];
    let activeSaves = 0;
    let maximumConcurrentSaves = 0;
    let releaseFirstSave: (() => void) | undefined;
    const firstSave = new Promise<void>((resolve) => {
      releaseFirstSave = resolve;
    });
    const scheduler = createPositionSaveScheduler({
      save: async (position) => {
        saved.push(position);
        activeSaves += 1;
        maximumConcurrentSaves = Math.max(maximumConcurrentSaves, activeSaves);
        if (position.x === 100) await firstSave;
        activeSaves -= 1;
      },
    });

    scheduler.push({ x: 100, y: 100, facing: "right" });
    vi.advanceTimersByTime(500);
    await settleMicrotasks();
    scheduler.push({ x: 200, y: 100, facing: "right" });
    const flushPromise = scheduler.flush();

    expect(saved).toEqual([{ x: 100, y: 100, facing: "right" }]);
    releaseFirstSave?.();
    await flushPromise;
    expect(saved).toEqual([
      { x: 100, y: 100, facing: "right" },
      { x: 200, y: 100, facing: "right" },
    ]);
    expect(maximumConcurrentSaves).toBe(1);
  });

  it("reports save failures without creating an unhandled rejection", async () => {
    const error = new Error("offline");
    const errors: unknown[] = [];
    const scheduler = createPositionSaveScheduler({
      save: () => Promise.reject(error),
      onError: (caught) => errors.push(caught),
    });

    scheduler.push({ x: 100, y: 100, facing: "down" });
    await scheduler.flush();

    expect(errors).toEqual([error]);
  });
});
