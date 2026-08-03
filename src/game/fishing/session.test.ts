import { describe, expect, it } from "vitest";
import {
  clearFishingSession,
  loadFishingSession,
  parseFishingSession,
  saveFishingSession,
} from "./session";

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => void values.delete(key),
    setItem: (key, value) => void values.set(key, value),
  };
}

describe("fishing session recovery", () => {
  it("round-trips a bounded active session and clears it", () => {
    const storage = memoryStorage();
    const session = {
      version: 1 as const,
      mode: "active" as const,
      attemptId: "attempt-1",
      invitation: "drift" as const,
      speciesId: "fish-1",
      seed: "seed",
      biteDelayMs: 1_500,
      activeDurationMs: 800,
      rulesPresetId: "gentle" as const,
      phrases: [],
    };
    saveFishingSession(storage, "player", session);
    expect(loadFishingSession(storage, "player")).toEqual(session);
    clearFishingSession(storage, "player");
    expect(loadFishingSession(storage, "player")).toBeNull();
  });

  it("rejects malformed and unknown-version records", () => {
    expect(parseFishingSession("not-json")).toBeNull();
    expect(parseFishingSession('{"version":2}')).toBeNull();
    expect(parseFishingSession('{"version":1,"mode":"active"}')).toBeNull();
  });

  it("rejects corrupt, oversized, and out-of-order local transcripts", () => {
    const active = {
      version: 1,
      mode: "active",
      attemptId: "attempt-1",
      invitation: "drift",
      speciesId: "fish-1",
      seed: "seed",
      biteDelayMs: 1_500,
      activeDurationMs: 800,
      phrases: [{ phraseIndex: 1, tapIntervalsMs: [600], alignmentPermille: 900 }],
    };
    expect(parseFishingSession(JSON.stringify(active))).toBeNull();
    expect(
      parseFishingSession(
        JSON.stringify({
          ...active,
          phrases: [{ phraseIndex: 0, tapIntervalsMs: [1, 2, 3, 4, 5], alignmentPermille: 900 }],
        }),
      ),
    ).toBeNull();
    expect(
      parseFishingSession(JSON.stringify({ ...active, activeDurationMs: 120_001 })),
    ).toBeNull();
    expect(parseFishingSession(JSON.stringify({ ...active, rulesPresetId: "unknown" }))).toBeNull();
  });

  it("accepts a retry-safe committing record", () => {
    const record = {
      version: 1,
      mode: "committing",
      attemptId: "attempt-2",
      invitation: "still",
      speciesId: "fish-2",
      requestedDisposition: "release",
      transcript: {
        durationMs: 4_000,
        outcome: "landed",
        reason: "harmony",
        phrases: [],
      },
    };
    expect(parseFishingSession(JSON.stringify(record))).toEqual(record);
  });
});
