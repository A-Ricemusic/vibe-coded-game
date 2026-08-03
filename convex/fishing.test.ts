/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  FISHING_CONTENT_VERSION,
  FISH_CATALOG,
  generateEncounterPhrase,
  getFishSpecies,
} from "../src/fishing";
import type { FishSpecies } from "../src/fishing";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const PLAYER_KEY = "fishing-test-player";
const FIRST_ATTEMPT = "attempt_0001";

afterEach(() => vi.useRealTimers());

type MutableFishingTranscript = {
  durationMs: number;
  outcome: "landed" | "escaped";
  reason: "harmony" | "fray" | "phrase_cap" | "missed_bite" | "let_go";
  phrases: Array<{
    phraseIndex: number;
    tapIntervalsMs: number[];
    alignmentPermille: number;
  }>;
};

function landedTranscript(species: FishSpecies, seed: string): MutableFishingTranscript {
  const phrases = Array.from({ length: 3 }, (_, phraseIndex) => {
    const phrase = generateEncounterPhrase(species, phraseIndex, seed);
    return {
      phraseIndex,
      tapIntervalsMs: [...phrase.beatIntervalsMs],
      alignmentPermille: 1_000,
    };
  });
  return {
    durationMs: 8_000,
    outcome: "landed",
    reason: "harmony",
    phrases,
  };
}

function escapedTranscript(species: FishSpecies, seed: string): MutableFishingTranscript {
  const phrases = Array.from({ length: species.phraseCap }, (_, phraseIndex) => {
    const phrase = generateEncounterPhrase(species, phraseIndex, seed);
    return {
      phraseIndex,
      tapIntervalsMs: phrase.beatIntervalsMs.map((interval) => Math.min(5_000, interval + 2_000)),
      alignmentPermille: 0,
    };
  });
  return {
    durationMs: 20_000,
    outcome: "escaped",
    reason: "phrase_cap",
    phrases,
  };
}

function storyCapTranscript(species: FishSpecies, seed: string): MutableFishingTranscript {
  const transcript = escapedTranscript(species, seed);
  return { ...transcript, outcome: "landed", reason: "phrase_cap" };
}

async function createSaveAndAttempt(
  t: ReturnType<typeof convexTest>,
  input: { playerKey?: string; attemptId?: string } = {},
) {
  const playerKey = input.playerKey ?? PLAYER_KEY;
  const attemptId = input.attemptId ?? FIRST_ATTEMPT;
  await t.mutation(api.saves.ensure, { playerKey });
  const attempt = await t.mutation(api.fishing.startFishing, {
    playerKey,
    attemptId,
    day: 1,
    habitatId: "terrace_pond",
    invitation: "still",
  });
  const species = getFishSpecies(attempt.speciesId);
  if (!species) throw new Error(`Missing test species ${attempt.speciesId}`);
  return { playerKey, attempt, species };
}

describe("fishing Convex functions", () => {
  test("startFishing is deterministic, retry-safe, indexed, and permits only one open context attempt", async () => {
    const t = convexTest(schema, modules);
    const { attempt } = await createSaveAndAttempt(t);
    const repeated = await t.mutation(api.fishing.startFishing, {
      playerKey: PLAYER_KEY,
      attemptId: FIRST_ATTEMPT,
      day: 1,
      habitatId: "terrace_pond",
      invitation: "still",
    });

    expect(repeated).toEqual(attempt);
    expect(attempt).toMatchObject({
      attemptId: FIRST_ATTEMPT,
      contentVersion: FISHING_CONTENT_VERSION,
      status: "open",
    });
    expect(attempt.seed).toMatch(/^[0-9a-f]{8}$/);
    expect(attempt.biteDelayMs).toBeGreaterThanOrEqual(900);
    expect(attempt.biteDelayMs).toBeLessThan(2_500);

    await expect(
      t.mutation(api.fishing.startFishing, {
        playerKey: PLAYER_KEY,
        attemptId: "attempt_0002",
        day: 1,
        habitatId: "terrace_pond",
        invitation: "drift",
      }),
    ).rejects.toThrow(/Finish or abandon/);

    const indexed = await t.run(async (ctx) => {
      const save = await ctx.db
        .query("gameSaves")
        .withIndex("by_player_key", (q) => q.eq("playerKey", PLAYER_KEY))
        .unique();
      if (!save) throw new Error("Missing test save");
      return await ctx.db
        .query("fishingAttempts")
        .withIndex("by_save_id_and_attempt_id", (q) =>
          q.eq("saveId", save._id).eq("attemptId", FIRST_ATTEMPT),
        )
        .unique();
    });
    expect(indexed?.speciesId).toBe(attempt.speciesId);
  });

  test("completeFishing recomputes a catch and duplicate completion grants one inventory reward", async () => {
    const t = convexTest(schema, modules);
    const { attempt, species } = await createSaveAndAttempt(t);
    const transcript = landedTranscript(species, attempt.seed);

    const completed = await t.mutation(api.fishing.completeFishing, {
      playerKey: PLAYER_KEY,
      attemptId: FIRST_ATTEMPT,
      transcript,
      requestedDisposition: "keep",
    });
    const repeated = await t.mutation(api.fishing.completeFishing, {
      playerKey: PLAYER_KEY,
      attemptId: FIRST_ATTEMPT,
      transcript,
      requestedDisposition: "release",
    });

    expect(completed).toMatchObject({
      speciesId: attempt.speciesId,
      disposition: "keep",
      caught: true,
      inventoryQuantity: 1,
      status: "completed",
    });
    expect(repeated).toEqual(completed);
    expect(completed.lengthCm).toBeGreaterThan(0);

    const summary = await t.query(api.fishing.getCollectionSummary, { playerKey: PLAYER_KEY });
    expect(summary).toMatchObject({
      catalogSpecies: 324,
      discoveredSpecies: 1,
      totalCaught: 1,
      totalReleased: 0,
      totalEscaped: 0,
      keptQuantity: 1,
    });
    const rows = await t.run(async (ctx) => {
      const save = await ctx.db
        .query("gameSaves")
        .withIndex("by_player_key", (q) => q.eq("playerKey", PLAYER_KEY))
        .unique();
      if (!save) throw new Error("Missing test save");
      const discovery = await ctx.db
        .query("fishingDiscoveries")
        .withIndex("by_save_id_and_species_id", (q) =>
          q.eq("saveId", save._id).eq("speciesId", attempt.speciesId),
        )
        .unique();
      const stack = await ctx.db
        .query("inventoryStacks")
        .withIndex("by_save_id_and_species_id_and_quality_band", (q) =>
          q
            .eq("saveId", save._id)
            .eq("speciesId", attempt.speciesId)
            .eq("qualityBand", completed.qualityBand),
        )
        .unique();
      return { discovery, stack };
    });
    expect(rows.discovery).toMatchObject({ caughtCount: 1, escapedCount: 0 });
    expect(rows.stack).toMatchObject({ quantity: 1 });
  });

  test("escaped oracle records one miss, one clue, and no inventory", async () => {
    const t = convexTest(schema, modules);
    const { attempt, species } = await createSaveAndAttempt(t);

    const completed = await t.mutation(api.fishing.completeFishing, {
      playerKey: PLAYER_KEY,
      attemptId: FIRST_ATTEMPT,
      transcript: escapedTranscript(species, attempt.seed),
      requestedDisposition: "keep",
    });

    expect(completed).toMatchObject({
      disposition: "escaped",
      caught: false,
      lengthCm: 0,
      inventoryQuantity: 0,
      clueRevealed: true,
    });
    await expect(
      t.query(api.fishing.getCollectionSummary, { playerKey: PLAYER_KEY }),
    ).resolves.toMatchObject({ totalCaught: 0, totalEscaped: 1, keptQuantity: 0 });
  });

  test("missed bite with no phrases records a canonical escape", async () => {
    const t = convexTest(schema, modules);
    await createSaveAndAttempt(t);

    const completed = await t.mutation(api.fishing.completeFishing, {
      playerKey: PLAYER_KEY,
      attemptId: FIRST_ATTEMPT,
      transcript: {
        durationMs: 1_500,
        outcome: "escaped",
        reason: "missed_bite",
        phrases: [],
      },
      requestedDisposition: "escaped",
    });

    expect(completed).toMatchObject({
      disposition: "escaped",
      caught: false,
      harmony: 0,
      fray: 0,
      clueRevealed: true,
    });
  });

  test("Wonder fish always photograph and release without entering inventory", async () => {
    const t = convexTest(schema, modules);
    const saveId = await t.mutation(api.saves.ensure, { playerKey: PLAYER_KEY });
    const wonder = FISH_CATALOG.find((species) => species.rarity === "wonder");
    if (!wonder) throw new Error("Catalog has no Wonder fish");
    const seed = "1234abcd";
    const now = Date.now();
    await t.run(async (ctx) => {
      await ctx.db.insert("fishingAttempts", {
        saveId,
        playerKey: PLAYER_KEY,
        attemptId: FIRST_ATTEMPT,
        habitatId: wonder.primaryHabitatId,
        day: 1,
        invitation: "still",
        speciesId: wonder.id,
        seed,
        contentVersion: wonder.contentVersion,
        biteDelayMs: 1_000,
        difficulty: wonder.difficulty,
        rarity: wonder.rarity,
        phraseCap: wonder.phraseCap,
        status: "open",
        startedAt: now,
        expiresAt: now + 60_000,
        updatedAt: now,
      });
    });

    const completed = await t.mutation(api.fishing.completeFishing, {
      playerKey: PLAYER_KEY,
      attemptId: FIRST_ATTEMPT,
      transcript: landedTranscript(wonder, seed),
      requestedDisposition: "keep",
    });
    expect(completed).toMatchObject({
      rarity: "wonder",
      disposition: "photograph_release",
      caught: true,
      inventoryQuantity: 0,
    });

    await t.run(async (ctx) => {
      await ctx.db.insert("fishingAttempts", {
        saveId,
        playerKey: PLAYER_KEY,
        attemptId: "attempt_wonder_02",
        habitatId: wonder.primaryHabitatId,
        day: 1,
        invitation: "still",
        speciesId: wonder.id,
        seed,
        contentVersion: wonder.contentVersion,
        biteDelayMs: 1_000,
        difficulty: wonder.difficulty,
        rarity: wonder.rarity,
        phraseCap: wonder.phraseCap,
        status: "open",
        startedAt: now,
        expiresAt: now + 60_000,
        updatedAt: now,
      });
    });
    await t.mutation(api.fishing.completeFishing, {
      playerKey: PLAYER_KEY,
      attemptId: "attempt_wonder_02",
      transcript: landedTranscript(wonder, seed),
      requestedDisposition: "photograph_release",
    });
    await expect(
      t.query(api.fishing.getCollectionSummary, { playerKey: PLAYER_KEY }),
    ).resolves.toMatchObject({ totalCaught: 2, totalReleased: 2, wonderPhotographed: 1 });
  });

  test("an attempt pins its accessibility oracle even if the profile changes", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.saves.ensure, { playerKey: PLAYER_KEY });
    await t.mutation(api.fishing.setComfort, {
      playerKey: PLAYER_KEY,
      assistPreset: "story",
    });
    const { attempt, species } = await createSaveAndAttempt(t);
    await t.mutation(api.fishing.setComfort, {
      playerKey: PLAYER_KEY,
      assistPreset: "brisk",
    });

    await expect(
      t.mutation(api.fishing.completeFishing, {
        playerKey: PLAYER_KEY,
        attemptId: FIRST_ATTEMPT,
        transcript: storyCapTranscript(species, attempt.seed),
        requestedDisposition: "release",
      }),
    ).resolves.toMatchObject({ caught: true, disposition: "release" });
  });

  test("wrong capability key cannot read or complete another player's attempt", async () => {
    const t = convexTest(schema, modules);
    const { attempt, species } = await createSaveAndAttempt(t);
    await t.mutation(api.saves.ensure, { playerKey: "other-fishing-player" });

    await expect(
      t.mutation(api.fishing.completeFishing, {
        playerKey: "other-fishing-player",
        attemptId: FIRST_ATTEMPT,
        transcript: landedTranscript(species, attempt.seed),
        requestedDisposition: "keep",
      }),
    ).rejects.toThrow(/Fishing attempt not found/);
    await expect(
      t.query(api.fishing.getCollectionSummary, { playerKey: "missing-fishing-player" }),
    ).rejects.toThrow(/Save not found/);
  });

  test("invalid inputs and bounded transcript checks are rejected", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.saves.ensure, { playerKey: PLAYER_KEY });

    await expect(
      t.mutation(api.fishing.startFishing, {
        playerKey: PLAYER_KEY,
        attemptId: "short",
        day: 1,
        habitatId: "terrace_pond",
        invitation: "still",
      }),
    ).rejects.toThrow(/Attempt ID/);
    await expect(
      t.mutation(api.fishing.startFishing, {
        playerKey: PLAYER_KEY,
        attemptId: FIRST_ATTEMPT,
        day: 2,
        habitatId: "terrace_pond",
        invitation: "still",
      }),
    ).rejects.toThrow(/current save/);
    await expect(
      t.mutation(api.fishing.startFishing, {
        playerKey: PLAYER_KEY,
        attemptId: FIRST_ATTEMPT,
        day: 1,
        habitatId: "not_a_habitat",
        invitation: "still",
      }),
    ).rejects.toThrow(/Unknown fishing habitat/);

    const { attempt } = await createSaveAndAttempt(t, {
      playerKey: "bounded-transcript-player",
      attemptId: "attempt_bound",
    });
    await expect(
      t.mutation(api.fishing.completeFishing, {
        playerKey: "bounded-transcript-player",
        attemptId: "attempt_bound",
        transcript: {
          durationMs: 2_000,
          outcome: "landed",
          reason: "harmony",
          phrases: [
            {
              phraseIndex: 0,
              tapIntervalsMs: [100, 100, 100, 100, 100],
              alignmentPermille: 1_000,
            },
          ],
        },
        requestedDisposition: "keep",
      }),
    ).rejects.toThrow(/1-4 intervals/);
    expect(attempt.status).toBe("open");
  });

  test("abandonAttempt is idempotent and an expired attempt cannot complete", async () => {
    const t = convexTest(schema, modules);
    await createSaveAndAttempt(t);
    const first = await t.mutation(api.fishing.abandonAttempt, {
      playerKey: PLAYER_KEY,
      attemptId: FIRST_ATTEMPT,
    });
    const second = await t.mutation(api.fishing.abandonAttempt, {
      playerKey: PLAYER_KEY,
      attemptId: FIRST_ATTEMPT,
    });
    expect(first).toEqual({
      attemptId: FIRST_ATTEMPT,
      status: "abandoned",
      reservationState: "restored",
    });
    expect(second).toEqual(first);

    const { attempt, species } = await createSaveAndAttempt(t, {
      playerKey: "expired-fishing-player",
      attemptId: "attempt_expired",
    });
    await t.run(async (ctx) => {
      const save = await ctx.db
        .query("gameSaves")
        .withIndex("by_player_key", (q) => q.eq("playerKey", "expired-fishing-player"))
        .unique();
      if (!save) throw new Error("Missing test save");
      const row = await ctx.db
        .query("fishingAttempts")
        .withIndex("by_save_id_and_attempt_id", (q) =>
          q.eq("saveId", save._id).eq("attemptId", "attempt_expired"),
        )
        .unique();
      if (!row) throw new Error("Missing test attempt");
      await ctx.db.patch(row._id, { expiresAt: 0 });
    });
    await expect(
      t.mutation(api.fishing.completeFishing, {
        playerKey: "expired-fishing-player",
        attemptId: "attempt_expired",
        transcript: landedTranscript(species, attempt.seed),
        requestedDisposition: "keep",
      }),
    ).rejects.toThrow(/expired/);
    await expect(
      t.mutation(api.fishing.startFishing, {
        playerKey: "expired-fishing-player",
        attemptId: "attempt_expired",
        day: 1,
        habitatId: "terrace_pond",
        invitation: "still",
      }),
    ).resolves.toMatchObject({ status: "abandoned", reservationState: "restored" });
    await expect(
      t.mutation(api.fishing.startFishing, {
        playerKey: "expired-fishing-player",
        attemptId: "attempt_after_expired_retry",
        day: 1,
        habitatId: "terrace_pond",
        invitation: "still",
      }),
    ).resolves.toMatchObject({ status: "open" });
  });

  test("one open attempt is enforced across habitats and attempt IDs cannot be rebound", async () => {
    const t = convexTest(schema, modules);
    await createSaveAndAttempt(t);

    await expect(
      t.mutation(api.fishing.startFishing, {
        playerKey: PLAYER_KEY,
        attemptId: "attempt_other_habitat",
        day: 1,
        habitatId: "beacon_rill",
        invitation: "drift",
      }),
    ).rejects.toThrow(/Finish or abandon/);
    await expect(
      t.mutation(api.fishing.startFishing, {
        playerKey: PLAYER_KEY,
        attemptId: FIRST_ATTEMPT,
        day: 1,
        habitatId: "beacon_rill",
        invitation: "still",
      }),
    ).rejects.toThrow(/different cast parameters/);
  });

  test("bait reservation is durable, abandon restores it, and recast cannot reroll the queued fish", async () => {
    const t = convexTest(schema, modules);
    const { attempt } = await createSaveAndAttempt(t);
    const reserved = await t.query(api.fishing.getContext, {
      playerKey: PLAYER_KEY,
      habitatId: "terrace_pond",
    });
    expect(reserved.profile.baitQuantity).toBe(19);
    expect(reserved.activeAttempt).toMatchObject({
      attemptId: FIRST_ATTEMPT,
      reservationState: "reserved",
    });

    await t.mutation(api.fishing.abandonAttempt, {
      playerKey: PLAYER_KEY,
      attemptId: FIRST_ATTEMPT,
    });
    const restored = await t.query(api.fishing.getContext, {
      playerKey: PLAYER_KEY,
      habitatId: "terrace_pond",
    });
    expect(restored.profile.baitQuantity).toBe(20);
    expect(restored.activeAttempt).toBeNull();

    const recast = await t.mutation(api.fishing.startFishing, {
      playerKey: PLAYER_KEY,
      attemptId: "attempt_recast",
      day: 1,
      habitatId: "terrace_pond",
      invitation: "skim",
    });
    expect(recast.speciesId).toBe(attempt.speciesId);
    expect(recast.seed).toBe(attempt.seed);
  });

  test("recovery expires an open attempt, restores bait, and unstrands the save", async () => {
    const t = convexTest(schema, modules);
    await createSaveAndAttempt(t);
    await t.run(async (ctx) => {
      const save = await ctx.db
        .query("gameSaves")
        .withIndex("by_player_key", (q) => q.eq("playerKey", PLAYER_KEY))
        .unique();
      if (!save) throw new Error("Missing save");
      const attempt = await ctx.db
        .query("fishingAttempts")
        .withIndex("by_save_id_and_attempt_id", (q) =>
          q.eq("saveId", save._id).eq("attemptId", FIRST_ATTEMPT),
        )
        .unique();
      if (!attempt) throw new Error("Missing attempt");
      await ctx.db.patch(attempt._id, { expiresAt: 0 });
    });

    await expect(
      t.mutation(api.fishing.recoverOpenAttempt, { playerKey: PLAYER_KEY }),
    ).resolves.toBeNull();
    const context = await t.query(api.fishing.getContext, {
      playerKey: PLAYER_KEY,
      habitatId: "terrace_pond",
    });
    expect(context.profile.baitQuantity).toBe(20);
    expect(context.activeAttempt).toBeNull();
    await expect(
      t.mutation(api.fishing.startFishing, {
        playerKey: PLAYER_KEY,
        attemptId: "attempt_after_expiry",
        day: 1,
        habitatId: "terrace_pond",
        invitation: "still",
      }),
    ).resolves.toMatchObject({ status: "open" });
  });

  test("completion atomically consumes bait and updates habitat favor and recent species", async () => {
    const t = convexTest(schema, modules);
    const { attempt, species } = await createSaveAndAttempt(t);
    const result = await t.mutation(api.fishing.completeFishing, {
      playerKey: PLAYER_KEY,
      attemptId: FIRST_ATTEMPT,
      transcript: landedTranscript(species, attempt.seed),
      requestedDisposition: "release",
    });
    const context = await t.query(api.fishing.getContext, {
      playerKey: PLAYER_KEY,
      habitatId: "terrace_pond",
    });
    expect(context.profile.baitQuantity).toBe(19);
    expect(context.habitat.favor).toBe(result.favorGranted);
    expect(context.habitat.recentSpeciesIds).toEqual([attempt.speciesId]);
    expect(context.activeAttempt).toBeNull();
    expect(context.recentAttempt).toMatchObject({
      attemptId: FIRST_ATTEMPT,
      status: "completed",
      reservationState: "consumed",
    });
  });

  test("start validates durable bait inventory and equipped ownership", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.saves.ensure, { playerKey: PLAYER_KEY });
    await t.mutation(api.fishing.setComfort, {
      playerKey: PLAYER_KEY,
      assistPreset: "gentle",
    });
    await t.run(async (ctx) => {
      const save = await ctx.db
        .query("gameSaves")
        .withIndex("by_player_key", (q) => q.eq("playerKey", PLAYER_KEY))
        .unique();
      if (!save) throw new Error("Missing save");
      const profile = await ctx.db
        .query("fishingProfiles")
        .withIndex("by_save_id", (q) => q.eq("saveId", save._id))
        .unique();
      if (!profile) throw new Error("Missing profile");
      await ctx.db.patch(profile._id, { baitQuantity: 0 });
    });
    await expect(
      t.mutation(api.fishing.startFishing, {
        playerKey: PLAYER_KEY,
        attemptId: FIRST_ATTEMPT,
        day: 1,
        habitatId: "terrace_pond",
        invitation: "still",
      }),
    ).rejects.toThrow(/No compatible fishing bait/);
  });

  test("transcripts reject phrases trailing a canonical terminal state", async () => {
    const t = convexTest(schema, modules);
    const { attempt, species } = await createSaveAndAttempt(t);
    const transcript = landedTranscript(species, attempt.seed);
    const trailingIndex = transcript.phrases.length;
    const trailing = generateEncounterPhrase(species, trailingIndex, attempt.seed);
    transcript.phrases.push({
      phraseIndex: trailingIndex,
      tapIntervalsMs: [...trailing.beatIntervalsMs],
      alignmentPermille: 1_000,
    });
    await expect(
      t.mutation(api.fishing.completeFishing, {
        playerKey: PLAYER_KEY,
        attemptId: FIRST_ATTEMPT,
        transcript,
        requestedDisposition: "keep",
      }),
    ).rejects.toThrow(/terminal|oracle|trailing/i);
  });

  test("bounded cleanup expires reservations and deletes retained closed rows", async () => {
    const t = convexTest(schema, modules);
    await createSaveAndAttempt(t);
    await t.run(async (ctx) => {
      const save = await ctx.db
        .query("gameSaves")
        .withIndex("by_player_key", (q) => q.eq("playerKey", PLAYER_KEY))
        .unique();
      if (!save) throw new Error("Missing save");
      const attempt = await ctx.db
        .query("fishingAttempts")
        .withIndex("by_save_id_and_attempt_id", (q) =>
          q.eq("saveId", save._id).eq("attemptId", FIRST_ATTEMPT),
        )
        .unique();
      if (!attempt) throw new Error("Missing attempt");
      await ctx.db.patch(attempt._id, { expiresAt: 1 });
    });
    const expired = await t.mutation(internal.fishing.expireAttempts, { now: 2, limit: 1 });
    expect(expired).toEqual({ expired: 1, deleted: 0, hasMore: true });
    const context = await t.query(api.fishing.getContext, {
      playerKey: PLAYER_KEY,
      habitatId: "terrace_pond",
    });
    expect(context.profile.baitQuantity).toBe(20);
    expect(context.activeAttempt).toBeNull();

    await t.run(async (ctx) => {
      const attempt = await ctx.db
        .query("fishingAttempts")
        .withIndex("by_status_and_delete_after", (q) => q.eq("status", "abandoned"))
        .unique();
      if (!attempt) throw new Error("Missing closed attempt");
      await ctx.db.patch(attempt._id, { deleteAfter: undefined });
    });
    const retained = await t.mutation(internal.fishing.expireAttempts, {
      now: 8 * 24 * 60 * 60 * 1_000,
      limit: 10,
    });
    expect(retained.deleted).toBe(0);
    await t.run(async (ctx) => {
      const attempt = await ctx.db
        .query("fishingAttempts")
        .withIndex("by_status_and_delete_after", (q) => q.eq("status", "abandoned"))
        .unique();
      if (!attempt) throw new Error("Missing retained attempt");
      await ctx.db.patch(attempt._id, { deleteAfter: 1 });
    });

    const deleted = await t.mutation(internal.fishing.expireAttempts, {
      now: 8 * 24 * 60 * 60 * 1_000,
      limit: 10,
    });
    expect(deleted.deleted).toBe(1);
  });

  test("the twelfth eligible server-owned slot forces a Wonder and completion resets pity", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.saves.ensure, { playerKey: PLAYER_KEY });
    const world = await t.mutation(api.world.ensureState, { playerKey: PLAYER_KEY });
    await t.mutation(api.world.enterPortal, {
      playerKey: PLAYER_KEY,
      transitionId: "pity_setup_to_reedwake",
      fromAreaId: "mosslight_terrace",
      portalId: "terrace_to_reedwake",
      worldRevision: world.worldRevision,
    });
    const first = await t.mutation(api.fishing.startFishing, {
      playerKey: PLAYER_KEY,
      attemptId: "attempt_pity_setup",
      day: 1,
      habitatId: "reed_channels",
      invitation: "still",
    });
    await t.mutation(api.fishing.abandonAttempt, {
      playerKey: PLAYER_KEY,
      attemptId: first.attemptId,
    });
    await t.run(async (ctx) => {
      const save = await ctx.db
        .query("gameSaves")
        .withIndex("by_player_key", (q) => q.eq("playerKey", PLAYER_KEY))
        .unique();
      if (!save) throw new Error("Missing save");
      const progress = await ctx.db
        .query("habitatFishingProgress")
        .withIndex("by_save_id_and_habitat_id", (q) =>
          q.eq("saveId", save._id).eq("habitatId", "reed_channels"),
        )
        .unique();
      if (!progress) throw new Error("Missing progress");
      await ctx.db.patch(progress._id, {
        wonderPity: 11,
        queuedSpeciesId: undefined,
        queuedSeed: undefined,
        queuedContentVersion: undefined,
        queuedDay: undefined,
        queuedWonderEligible: undefined,
      });
    });

    const forced = await t.mutation(api.fishing.startFishing, {
      playerKey: PLAYER_KEY,
      attemptId: "attempt_pity_forced",
      day: 1,
      habitatId: "reed_channels",
      invitation: "drift",
    });
    const wonder = getFishSpecies(forced.speciesId);
    if (!wonder) throw new Error("Missing forced species");
    expect(wonder.rarity).toBe("wonder");
    await t.mutation(api.fishing.completeFishing, {
      playerKey: PLAYER_KEY,
      attemptId: forced.attemptId,
      transcript: landedTranscript(wonder, forced.seed),
      requestedDisposition: "keep",
    });
    const context = await t.query(api.fishing.getContext, {
      playerKey: PLAYER_KEY,
      habitatId: "reed_channels",
    });
    expect(context.habitat.wonderPity).toBe(0);
  });

  test("journal is indexed, paginated, and scoped to the player capability", async () => {
    const t = convexTest(schema, modules);
    const { attempt, species } = await createSaveAndAttempt(t);
    await t.mutation(api.fishing.completeFishing, {
      playerKey: PLAYER_KEY,
      attemptId: FIRST_ATTEMPT,
      transcript: landedTranscript(species, attempt.seed),
      requestedDisposition: "release",
    });
    await t.mutation(api.saves.ensure, { playerKey: "journal-other-player" });

    const page = await t.query(api.fishing.listJournal, {
      playerKey: PLAYER_KEY,
      paginationOpts: { numItems: 1, cursor: null },
    });
    expect(page.page).toHaveLength(1);
    expect(page.page[0]).toMatchObject({ speciesId: species.id, caughtCount: 1 });
    const otherPage = await t.query(api.fishing.listJournal, {
      playerKey: "journal-other-player",
      paginationOpts: { numItems: 1, cursor: null },
    });
    expect(otherPage.page).toEqual([]);
  });

  test("active attempts complete from their pinned definition after the catalog version advances", async () => {
    const t = convexTest(schema, modules);
    const { attempt, species } = await createSaveAndAttempt(t);
    await t.run(async (ctx) => {
      const save = await ctx.db
        .query("gameSaves")
        .withIndex("by_player_key", (q) => q.eq("playerKey", PLAYER_KEY))
        .unique();
      if (!save) throw new Error("Missing save");
      const row = await ctx.db
        .query("fishingAttempts")
        .withIndex("by_save_id_and_attempt_id", (q) =>
          q.eq("saveId", save._id).eq("attemptId", FIRST_ATTEMPT),
        )
        .unique();
      if (!row?.definitionSnapshot) throw new Error("Missing pinned definition");
      expect(row.definitionSnapshot.phraseIntervalsMs).toHaveLength(species.phraseCap);
      await ctx.db.patch(row._id, {
        contentVersion: 77,
        definitionSnapshot: { ...row.definitionSnapshot, contentVersion: 77 },
      });
    });

    await expect(
      t.query(api.fishing.getActiveDefinition, {
        playerKey: PLAYER_KEY,
        speciesId: species.id,
        contentVersion: 77,
      }),
    ).resolves.toMatchObject({
      contentVersion: 77,
      phraseCap: species.phraseCap,
      difficulty: species.difficulty,
    });

    await expect(
      t.mutation(api.fishing.completeFishing, {
        playerKey: PLAYER_KEY,
        attemptId: FIRST_ATTEMPT,
        transcript: landedTranscript(species, attempt.seed),
        requestedDisposition: "release",
      }),
    ).resolves.toMatchObject({
      speciesId: species.id,
      status: "completed",
      caught: true,
    });
  });

  test("legacy attempts without a matching versioned definition fail closed", async () => {
    const t = convexTest(schema, modules);
    const { attempt, species } = await createSaveAndAttempt(t);
    await t.run(async (ctx) => {
      const save = await ctx.db
        .query("gameSaves")
        .withIndex("by_player_key", (q) => q.eq("playerKey", PLAYER_KEY))
        .unique();
      if (!save) throw new Error("Missing save");
      const row = await ctx.db
        .query("fishingAttempts")
        .withIndex("by_save_id_and_attempt_id", (q) =>
          q.eq("saveId", save._id).eq("attemptId", FIRST_ATTEMPT),
        )
        .unique();
      if (!row) throw new Error("Missing attempt");
      await ctx.db.patch(row._id, { contentVersion: 77, definitionSnapshot: undefined });
    });
    await expect(
      t.mutation(api.fishing.completeFishing, {
        playerKey: PLAYER_KEY,
        attemptId: FIRST_ATTEMPT,
        transcript: landedTranscript(species, attempt.seed),
        requestedDisposition: "release",
      }),
    ).rejects.toThrow(/no matching versioned fishing definition/);
  });

  test("pinned Fray-100 transcripts require the canonical fray terminal reason", async () => {
    const t = convexTest(schema, modules);
    const saveId = await t.mutation(api.saves.ensure, { playerKey: PLAYER_KEY });
    const now = Date.now();
    await t.run(async (ctx) => {
      await ctx.db.insert("fishingAttempts", {
        saveId,
        attemptId: "attempt_fray_terminal",
        habitatId: "terrace_pond",
        day: 1,
        invitation: "still",
        speciesId: "pinned.fray.oracle",
        seed: "fray-terminal-seed",
        contentVersion: 91,
        biteDelayMs: 1_000,
        difficulty: 4,
        rarity: "common",
        phraseCap: 7,
        assistPreset: "natural",
        definitionSnapshot: {
          contentVersion: 91,
          rarity: "common",
          difficulty: 4,
          phraseCap: 7,
          sizeMinimumCm: 10,
          sizeMaximumCm: 20,
          releaseFavor: 1,
          phraseIntervalsMs: Array.from({ length: 7 }, () => [500]),
        },
        status: "open",
        startedAt: now,
        expiresAt: now + 60_000,
        updatedAt: now,
      });
    });
    const phrases = Array.from({ length: 7 }, (_, phraseIndex) => ({
      phraseIndex,
      tapIntervalsMs: [5_000],
      alignmentPermille: 0,
    }));

    await expect(
      t.mutation(api.fishing.completeFishing, {
        playerKey: PLAYER_KEY,
        attemptId: "attempt_fray_terminal",
        transcript: {
          durationMs: 20_000,
          outcome: "escaped",
          reason: "phrase_cap",
          phrases,
        },
        requestedDisposition: "escaped",
      }),
    ).rejects.toThrow(/outcome_does_not_match_oracle/);
    await expect(
      t.mutation(api.fishing.completeFishing, {
        playerKey: PLAYER_KEY,
        attemptId: "attempt_fray_terminal",
        transcript: { durationMs: 20_000, outcome: "escaped", reason: "let_go", phrases },
        requestedDisposition: "escaped",
      }),
    ).rejects.toThrow(/outcome_does_not_match_oracle/);

    await expect(
      t.mutation(api.fishing.completeFishing, {
        playerKey: PLAYER_KEY,
        attemptId: "attempt_fray_terminal",
        transcript: { durationMs: 20_000, outcome: "escaped", reason: "fray", phrases },
        requestedDisposition: "escaped",
      }),
    ).resolves.toMatchObject({ caught: false, fray: 100, disposition: "escaped" });
  });

  test("cleanup schedules bounded continuations until a backlog larger than fifty is drained", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const saveId = await t.mutation(api.saves.ensure, { playerKey: PLAYER_KEY });
    const species = FISH_CATALOG[0];
    if (!species) throw new Error("Catalog is empty");
    await t.run(async (ctx) => {
      for (let index = 0; index < 55; index += 1) {
        // Test setup writes a deliberate retention backlog before invoking the bounded worker.
        // oxlint-disable-next-line no-await-in-loop
        await ctx.db.insert("fishingAttempts", {
          saveId,
          attemptId: `backlog_${index.toString().padStart(3, "0")}`,
          habitatId: "terrace_pond",
          day: 1,
          invitation: "still",
          speciesId: species.id,
          seed: `seed_${index}`,
          contentVersion: species.contentVersion,
          biteDelayMs: 1_000,
          difficulty: species.difficulty,
          rarity: species.rarity,
          phraseCap: species.phraseCap,
          reservationState: "restored",
          status: "open",
          startedAt: 0,
          expiresAt: 1,
          updatedAt: 0,
        });
      }
    });

    const firstBatch = await t.mutation(internal.fishing.expireAttempts, {
      now: 2,
      limit: 50,
    });
    expect(firstBatch).toEqual({ expired: 50, deleted: 0, hasMore: true });
    const remainingBeforeContinuation = await t.run(async (ctx) =>
      ctx.db
        .query("fishingAttempts")
        .withIndex("by_save_id_and_status", (q) => q.eq("saveId", saveId).eq("status", "open"))
        .take(100),
    );
    expect(remainingBeforeContinuation).toHaveLength(5);

    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    const remainingAfterContinuation = await t.run(async (ctx) =>
      ctx.db
        .query("fishingAttempts")
        .withIndex("by_save_id_and_status", (q) => q.eq("saveId", saveId).eq("status", "open"))
        .take(100),
    );
    expect(remainingAfterContinuation).toEqual([]);
    vi.useRealTimers();
  });
});
