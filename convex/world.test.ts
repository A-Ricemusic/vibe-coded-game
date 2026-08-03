/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const PLAYER_KEY = "world-test-player";

async function createWorld(t: ReturnType<typeof convexTest>, playerKey = PLAYER_KEY) {
  await t.mutation(api.saves.ensure, { playerKey });
  return await t.mutation(api.world.ensureState, { playerKey });
}

async function enterReedwake(t: ReturnType<typeof convexTest>, playerKey = PLAYER_KEY) {
  const state = await createWorld(t, playerKey);
  return await t.mutation(api.world.enterPortal, {
    playerKey,
    transitionId: "transition_to_reedwake",
    fromAreaId: "mosslight_terrace",
    portalId: "terrace_to_reedwake",
    worldRevision: state.worldRevision,
  });
}

async function createTransitionReceipts(
  t: ReturnType<typeof convexTest>,
  index: number,
  count: number,
  areaId: "mosslight_terrace" | "reedwake_crossing",
  worldRevision: number,
): Promise<void> {
  if (index >= count) return;
  const fromTerrace = areaId === "mosslight_terrace";
  const result = await t.mutation(api.world.enterPortal, {
    playerKey: PLAYER_KEY,
    transitionId: `bounded_transition_${index}`,
    fromAreaId: areaId,
    portalId: fromTerrace ? "terrace_to_reedwake" : "reedwake_to_terrace",
    worldRevision,
  });
  if (result.areaId === "siltglass_conservatory") {
    throw new Error("bounded Terrace/Reedwake route entered Siltglass unexpectedly");
  }
  await createTransitionReceipts(t, index + 1, count, result.areaId, result.worldRevision);
}

describe("world persistence and semantic travel", () => {
  test("legacy saves read safely and migrate idempotently to a clamped Terrace location", async () => {
    const t = convexTest(schema, modules);
    const saveId = await t.mutation(api.saves.ensure, { playerKey: PLAYER_KEY });
    await t.run(async (ctx) => {
      await ctx.db.patch(saveId, { player: { x: -500, y: 9_999, facing: "left" } });
    });

    const before = await t.query(api.world.getState, { playerKey: PLAYER_KEY });
    expect(before).toMatchObject({
      initialized: false,
      areaId: "mosslight_terrace",
      spawnId: "terrace_home",
      worldRevision: 0,
      position: { x: 48, y: 848, facing: "left" },
      unlockedAreaIds: ["mosslight_terrace", "reedwake_crossing"],
      progressFlags: [],
    });

    const first = await t.mutation(api.world.ensureState, { playerKey: PLAYER_KEY });
    const second = await t.mutation(api.world.ensureState, { playerKey: PLAYER_KEY });
    expect(first).toEqual(second);
    expect(first.initialized).toBe(true);

    const rows = await t.run(async (ctx) => {
      const locations = await ctx.db
        .query("playerLocations")
        .withIndex("by_save_id_and_area_id", (q) => q.eq("saveId", saveId))
        .take(4);
      const progress = await ctx.db
        .query("areaProgress")
        .withIndex("by_save_id_and_area_id", (q) => q.eq("saveId", saveId))
        .take(4);
      const save = await ctx.db.get("gameSaves", saveId);
      return { locations, progress, save };
    });
    expect(rows.locations).toHaveLength(1);
    expect(rows.progress).toHaveLength(3);
    expect(rows.progress.filter((row) => row.unlocked).map((row) => row.areaId)).toEqual([
      "mosslight_terrace",
      "reedwake_crossing",
    ]);
    expect(rows.save).toMatchObject({
      schemaVersion: 2,
      currentAreaId: "mosslight_terrace",
      currentSpawnId: "terrace_home",
      worldRevision: 0,
    });
  });

  test("travel is semantic, retry-idempotent, and reload preserves current per-area location", async () => {
    const t = convexTest(schema, modules);
    const initial = await createWorld(t);
    const args = {
      playerKey: PLAYER_KEY,
      transitionId: "transition_roundtrip_1",
      fromAreaId: "mosslight_terrace" as const,
      portalId: "terrace_to_reedwake",
      worldRevision: initial.worldRevision,
    };
    const entered = await t.mutation(api.world.enterPortal, args);
    const retried = await t.mutation(api.world.enterPortal, args);
    expect(retried).toEqual(entered);
    expect(entered).toEqual({
      areaId: "reedwake_crossing",
      spawnId: "reedwake_from_terrace",
      worldRevision: 1,
      position: { x: 144, y: 480, facing: "right" },
    });

    await t.mutation(api.world.updateLocation, {
      playerKey: PLAYER_KEY,
      areaId: "reedwake_crossing",
      worldRevision: 1,
      expectedLocationRevision: 0,
      x: 612,
      y: 544,
      facing: "down",
    });
    await expect(t.query(api.world.getState, { playerKey: PLAYER_KEY })).resolves.toMatchObject({
      areaId: "reedwake_crossing",
      worldRevision: 1,
      position: { x: 612, y: 544, facing: "down" },
    });

    const terrace = await t.mutation(api.world.enterPortal, {
      playerKey: PLAYER_KEY,
      transitionId: "transition_roundtrip_2",
      fromAreaId: "reedwake_crossing",
      portalId: "reedwake_to_terrace",
      worldRevision: 1,
    });
    expect(terrace).toMatchObject({
      areaId: "mosslight_terrace",
      spawnId: "terrace_from_reedwake",
      worldRevision: 2,
    });

    const pinnedRetry = await t.mutation(api.world.enterPortal, args);
    expect(pinnedRetry).toEqual(entered);
    await expect(t.query(api.world.getState, { playerKey: PLAYER_KEY })).resolves.toMatchObject({
      areaId: "mosslight_terrace",
      worldRevision: 2,
    });
  });

  test("same-visit location revisions require a token and reject delayed writes", async () => {
    const t = convexTest(schema, modules);
    const state = await createWorld(t);
    const first = await t.mutation(api.world.updateLocation, {
      playerKey: PLAYER_KEY,
      areaId: "mosslight_terrace",
      worldRevision: state.worldRevision,
      expectedLocationRevision: state.locationRevision,
      x: 500,
      y: 410,
      facing: "right",
    });
    expect(first.locationRevision).toBe(1);

    await expect(
      t.mutation(api.world.updateLocation, {
        playerKey: PLAYER_KEY,
        areaId: "mosslight_terrace",
        worldRevision: state.worldRevision,
        expectedLocationRevision: state.locationRevision,
        x: 200,
        y: 220,
        facing: "left",
      }),
    ).rejects.toThrow(/superseded by a newer write/);
    await expect(t.query(api.world.getState, { playerKey: PLAYER_KEY })).resolves.toMatchObject({
      locationRevision: 1,
      position: { x: 500, y: 410, facing: "right" },
    });

    await expect(
      t.mutation(api.world.updateLocation, {
        playerKey: PLAYER_KEY,
        areaId: "mosslight_terrace",
        worldRevision: state.worldRevision,
        expectedLocationRevision: first.locationRevision,
        x: 520,
        y: 430,
        facing: "down",
      }),
    ).resolves.toMatchObject({ locationRevision: 2 });

    await expect(
      // @ts-expect-error Required revision tokens are also enforced by Convex at runtime.
      t.mutation(api.world.updateLocation, {
        playerKey: PLAYER_KEY,
        areaId: "mosslight_terrace",
        worldRevision: state.worldRevision,
        x: 540,
        y: 450,
        facing: "up",
      }),
    ).rejects.toThrow(/expectedLocationRevision/);
  });

  test("locked, spoofed, and stale transitions and locations are rejected", async () => {
    const t = convexTest(schema, modules);
    const reedwake = await enterReedwake(t);

    await expect(
      t.mutation(api.world.enterPortal, {
        playerKey: PLAYER_KEY,
        transitionId: "transition_spoofed",
        fromAreaId: "reedwake_crossing",
        portalId: "terrace_to_reedwake",
        worldRevision: reedwake.worldRevision,
      }),
    ).rejects.toThrow(/Unknown portal/);
    await expect(
      t.mutation(api.world.enterPortal, {
        playerKey: PLAYER_KEY,
        transitionId: "transition_locked",
        fromAreaId: "reedwake_crossing",
        portalId: "reedwake_to_siltglass",
        worldRevision: reedwake.worldRevision,
      }),
    ).rejects.toThrow(/Glassway/);
    await expect(
      t.mutation(api.world.updateLocation, {
        playerKey: PLAYER_KEY,
        areaId: "mosslight_terrace",
        worldRevision: 0,
        expectedLocationRevision: 0,
        x: 300,
        y: 300,
        facing: "up",
      }),
    ).rejects.toThrow(/current area/);
    await expect(
      t.mutation(api.world.updateLocation, {
        playerKey: PLAYER_KEY,
        areaId: "reedwake_crossing",
        worldRevision: 0,
        expectedLocationRevision: 0,
        x: 300,
        y: 300,
        facing: "up",
      }),
    ).rejects.toThrow(/earlier area visit/);
  });

  test("Olo then the Glassway unlock Siltglass idempotently", async () => {
    const t = convexTest(schema, modules);
    const reedwake = await enterReedwake(t);
    const interactionArgs = {
      playerKey: PLAYER_KEY,
      areaId: "reedwake_crossing" as const,
      worldRevision: reedwake.worldRevision,
    };

    await expect(
      t.mutation(api.world.performInteraction, {
        ...interactionArgs,
        interactionId: "glassway_marker",
      }),
    ).rejects.toThrow(/Speak with Olo/);
    await expect(
      t.mutation(api.world.performInteraction, {
        ...interactionArgs,
        interactionId: "olo_intro",
      }),
    ).resolves.toEqual({ interactionId: "olo_intro", status: "completed", unlockedAreaId: null });
    await expect(t.query(api.world.getState, { playerKey: PLAYER_KEY })).resolves.toMatchObject({
      progressFlags: ["met_olo"],
    });
    await expect(
      t.mutation(api.world.performInteraction, {
        ...interactionArgs,
        interactionId: "olo_intro",
      }),
    ).resolves.toMatchObject({ status: "already_completed" });
    await expect(
      t.mutation(api.world.performInteraction, {
        ...interactionArgs,
        interactionId: "glassway_marker",
      }),
    ).resolves.toEqual({
      interactionId: "glassway_marker",
      status: "completed",
      unlockedAreaId: "siltglass_conservatory",
    });
    await expect(t.query(api.world.getState, { playerKey: PLAYER_KEY })).resolves.toMatchObject({
      progressFlags: ["met_olo", "glassway_marker_tuned"],
      unlockedAreaIds: ["mosslight_terrace", "reedwake_crossing", "siltglass_conservatory"],
    });
    await expect(
      t.mutation(api.world.performInteraction, {
        ...interactionArgs,
        interactionId: "glassway_marker",
      }),
    ).resolves.toMatchObject({ status: "already_completed" });

    await expect(
      t.mutation(api.world.enterPortal, {
        playerKey: PLAYER_KEY,
        transitionId: "transition_to_siltglass",
        fromAreaId: "reedwake_crossing",
        portalId: "reedwake_to_siltglass",
        worldRevision: reedwake.worldRevision,
      }),
    ).resolves.toEqual({
      areaId: "siltglass_conservatory",
      spawnId: "siltglass_from_reedwake",
      worldRevision: 2,
      position: { x: 640, y: 792, facing: "up" },
    });
  });

  test("transition IDs cannot be rebound to another request", async () => {
    const t = convexTest(schema, modules);
    const initial = await createWorld(t);
    await t.mutation(api.world.enterPortal, {
      playerKey: PLAYER_KEY,
      transitionId: "transition_conflict",
      fromAreaId: "mosslight_terrace",
      portalId: "terrace_to_reedwake",
      worldRevision: initial.worldRevision,
    });
    await expect(
      t.mutation(api.world.enterPortal, {
        playerKey: PLAYER_KEY,
        transitionId: "transition_conflict",
        fromAreaId: "reedwake_crossing",
        portalId: "reedwake_to_terrace",
        worldRevision: 1,
      }),
    ).rejects.toThrow(/bound to another portal/);
  });

  test("transition receipt retention stays bounded per save", async () => {
    const t = convexTest(schema, modules);
    const initial = await createWorld(t);
    await createTransitionReceipts(t, 0, 40, "mosslight_terrace", initial.worldRevision);

    const receipts = await t.run(async (ctx) => {
      const save = await ctx.db
        .query("gameSaves")
        .withIndex("by_player_key", (q) => q.eq("playerKey", PLAYER_KEY))
        .unique();
      if (!save) throw new Error("test save missing");
      return await ctx.db
        .query("worldTransitionReceipts")
        .withIndex("by_save_id_and_created_at", (q) => q.eq("saveId", save._id))
        .take(40);
    });
    expect(receipts).toHaveLength(32);
    expect(receipts.some((receipt) => receipt.transitionId === "bounded_transition_0")).toBe(false);
    expect(receipts.some((receipt) => receipt.transitionId === "bounded_transition_39")).toBe(true);
  });

  test("player capability keys isolate world reads and writes", async () => {
    const t = convexTest(schema, modules);
    await createWorld(t, "world-owner-capability");
    await t.mutation(api.saves.ensure, { playerKey: "world-other-capability" });

    await expect(
      t.mutation(api.world.updateLocation, {
        playerKey: "world-other-capability",
        areaId: "mosslight_terrace",
        worldRevision: 0,
        expectedLocationRevision: 0,
        x: 900,
        y: 700,
        facing: "right",
      }),
    ).resolves.toMatchObject({ areaId: "mosslight_terrace" });
    const owner = await t.query(api.world.getState, { playerKey: "world-owner-capability" });
    expect(owner.position).toEqual({ x: 384, y: 320, facing: "down" });
    await expect(
      t.query(api.world.getState, { playerKey: "missing-world-capability" }),
    ).rejects.toThrow(/Save not found/);
  });

  test("an open fishing attempt blocks travel and initialized saves cannot fish another area", async () => {
    const t = convexTest(schema, modules);
    const state = await createWorld(t);
    await expect(
      t.mutation(api.fishing.startFishing, {
        playerKey: PLAYER_KEY,
        attemptId: "world_fishing_attempt",
        day: 1,
        habitatId: "reed_channels",
        invitation: "drift",
      }),
    ).rejects.toThrow(/does not belong to the current area/);

    await t.mutation(api.fishing.startFishing, {
      playerKey: PLAYER_KEY,
      attemptId: "world_fishing_attempt",
      day: 1,
      habitatId: "terrace_pond",
      invitation: "drift",
    });
    await expect(
      t.mutation(api.world.enterPortal, {
        playerKey: PLAYER_KEY,
        transitionId: "transition_while_fishing",
        fromAreaId: "mosslight_terrace",
        portalId: "terrace_to_reedwake",
        worldRevision: state.worldRevision,
      }),
    ).rejects.toThrow(/active fishing attempt/);
  });

  test("legacy saves are treated as Terrace before world initialization for fishing", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.saves.ensure, { playerKey: PLAYER_KEY });
    await expect(
      t.mutation(api.fishing.startFishing, {
        playerKey: PLAYER_KEY,
        attemptId: "legacy_reedwake_attempt",
        day: 1,
        habitatId: "reed_channels",
        invitation: "drift",
      }),
    ).rejects.toThrow(/does not belong to the current area/);
    await expect(
      t.mutation(api.fishing.startFishing, {
        playerKey: PLAYER_KEY,
        attemptId: "legacy_terrace_attempt",
        day: 1,
        habitatId: "terrace_pond",
        invitation: "drift",
      }),
    ).resolves.toMatchObject({ status: "open" });
  });
});
