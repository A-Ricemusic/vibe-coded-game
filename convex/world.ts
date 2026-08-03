import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import {
  facingValidator,
  playableAreaIdValidator,
  worldInteractionIdValidator,
} from "./model/validators";
import { getWorldPortal, getWorldSpawn, WORLD_AREA_REGISTRY } from "../src/world/registry";
import {
  PLAYABLE_AREA_IDS,
  type PlayableAreaId,
  type PortalDefinition,
  type SpawnDefinition,
} from "../src/world/types";

const MAX_PLAYER_KEY_LENGTH = 128;
const MAX_TRANSITION_RECEIPTS_PER_SAVE = 32;
const TRANSITION_RECEIPT_TTL_MS = 7 * 24 * 60 * 60 * 1_000;
const TRANSITION_ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;
const WORLD_SCHEMA_VERSION = 2;

export { PLAYABLE_AREA_IDS };
export type { PlayableAreaId };

type Facing = "up" | "down" | "left" | "right";
type Position = { x: number; y: number; facing: Facing };
type TransitionResult = {
  areaId: PlayableAreaId;
  spawnId: string;
  worldRevision: number;
  position: Position;
};

const positionValidator = v.object({ x: v.number(), y: v.number(), facing: facingValidator });
const worldProgressFlagValidator = v.union(
  v.literal("met_olo"),
  v.literal("glassway_marker_tuned"),
);
const worldStateValidator = v.object({
  initialized: v.boolean(),
  areaId: playableAreaIdValidator,
  spawnId: v.string(),
  worldRevision: v.number(),
  locationRevision: v.number(),
  position: positionValidator,
  unlockedAreaIds: v.array(playableAreaIdValidator),
  progressFlags: v.array(worldProgressFlagValidator),
});
const transitionResultValidator = v.object({
  areaId: playableAreaIdValidator,
  spawnId: v.string(),
  worldRevision: v.number(),
  position: positionValidator,
});
const updateLocationResultValidator = v.object({
  areaId: playableAreaIdValidator,
  worldRevision: v.number(),
  locationRevision: v.number(),
  position: positionValidator,
});
const interactionResultValidator = v.object({
  interactionId: worldInteractionIdValidator,
  status: v.union(v.literal("completed"), v.literal("already_completed")),
  unlockedAreaId: v.union(playableAreaIdValidator, v.null()),
});

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

function validatePlayerKey(playerKey: string) {
  if (playerKey.trim().length === 0 || playerKey.length > MAX_PLAYER_KEY_LENGTH) {
    fail("INVALID_PLAYER_KEY", "Invalid player key");
  }
}

function validateRevision(revision: number) {
  if (!Number.isSafeInteger(revision) || revision < 0) {
    fail("INVALID_WORLD_REVISION", "World revision must be a non-negative integer");
  }
}

function validateLocationRevision(revision: number) {
  if (!Number.isSafeInteger(revision) || revision < 0) {
    fail("INVALID_LOCATION_REVISION", "Location revision must be a non-negative integer");
  }
}

function validateTransitionId(transitionId: string) {
  if (!TRANSITION_ID_PATTERN.test(transitionId)) {
    fail("INVALID_TRANSITION_ID", "Transition ID must be 8-80 URL-safe characters");
  }
}

function clampPosition(areaId: PlayableAreaId, position: Position): Position {
  if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) {
    fail("INVALID_POSITION", "Position must be finite");
  }
  const bounds = WORLD_AREA_REGISTRY[areaId].bounds;
  return {
    x: Math.round(Math.max(bounds.minX, Math.min(bounds.maxX, position.x))),
    y: Math.round(Math.max(bounds.minY, Math.min(bounds.maxY, position.y))),
    facing: position.facing,
  };
}

function requireSpawn(areaId: PlayableAreaId, spawnId: string): SpawnDefinition {
  const spawn = getWorldSpawn(areaId, spawnId);
  if (!spawn) fail("INVALID_SPAWN", "World registry references an unknown spawn");
  return spawn;
}

function requirePortal(areaId: PlayableAreaId, portalId: string): PortalDefinition {
  const portal = getWorldPortal(areaId, portalId);
  if (!portal) fail("INVALID_PORTAL", "Unknown portal for the current area");
  requireSpawn(portal.destinationAreaId, portal.destinationSpawnId);
  return portal;
}

function spawnPosition(spawn: SpawnDefinition): Position {
  return { x: spawn.x, y: spawn.y, facing: spawn.facing };
}

async function requireSave(ctx: Pick<QueryCtx, "db"> | Pick<MutationCtx, "db">, playerKey: string) {
  const save = await ctx.db
    .query("gameSaves")
    .withIndex("by_player_key", (q) => q.eq("playerKey", playerKey))
    .unique();
  if (!save) fail("SAVE_NOT_FOUND", "Save not found");
  return save;
}

async function getLocation(
  ctx: Pick<QueryCtx, "db"> | Pick<MutationCtx, "db">,
  saveId: Doc<"gameSaves">["_id"],
  areaId: PlayableAreaId,
) {
  return await ctx.db
    .query("playerLocations")
    .withIndex("by_save_id_and_area_id", (q) => q.eq("saveId", saveId).eq("areaId", areaId))
    .unique();
}

async function getAreaProgress(
  ctx: Pick<QueryCtx, "db"> | Pick<MutationCtx, "db">,
  saveId: Doc<"gameSaves">["_id"],
  areaId: PlayableAreaId,
) {
  return await ctx.db
    .query("areaProgress")
    .withIndex("by_save_id_and_area_id", (q) => q.eq("saveId", saveId).eq("areaId", areaId))
    .unique();
}

async function getTransitionReceipt(
  ctx: MutationCtx,
  saveId: Doc<"gameSaves">["_id"],
  transitionId: string,
) {
  return await ctx.db
    .query("worldTransitionReceipts")
    .withIndex("by_save_id_and_transition_id", (q) =>
      q.eq("saveId", saveId).eq("transitionId", transitionId),
    )
    .unique();
}

function defaultAreaProgress(save: Doc<"gameSaves">, areaId: PlayableAreaId, now: number) {
  const unlocked = areaId !== "siltglass_conservatory";
  return {
    saveId: save._id,
    areaId,
    unlocked,
    restorationStage: 0,
    oloIntroduced: false,
    glasswayTuned: false,
    ...(unlocked ? { unlockedAtDay: save.day } : {}),
    lastVisitDay: areaId === "mosslight_terrace" ? save.day : 0,
    updatedAt: now,
  };
}

async function ensureAreaProgressRows(ctx: MutationCtx, save: Doc<"gameSaves">, now: number) {
  await Promise.all(
    PLAYABLE_AREA_IDS.map(async (areaId) => {
      const existing = await getAreaProgress(ctx, save._id, areaId);
      if (!existing) {
        await ctx.db.insert("areaProgress", defaultAreaProgress(save, areaId, now));
      }
    }),
  );
}

async function ensureWorldRows(ctx: MutationCtx, originalSave: Doc<"gameSaves">) {
  const now = Date.now();
  const areaId = originalSave.currentAreaId ?? "mosslight_terrace";
  const definition = WORLD_AREA_REGISTRY[areaId];
  const spawnId = originalSave.currentSpawnId ?? definition.defaultSpawnId;
  requireSpawn(areaId, spawnId);
  const worldRevision = originalSave.worldRevision ?? 0;
  await ensureAreaProgressRows(ctx, originalSave, now);

  const existingLocation = await getLocation(ctx, originalSave._id, areaId);
  if (!existingLocation) {
    const initialPosition =
      areaId === "mosslight_terrace"
        ? clampPosition(areaId, originalSave.player)
        : spawnPosition(requireSpawn(areaId, spawnId));
    await ctx.db.insert("playerLocations", {
      saveId: originalSave._id,
      areaId,
      ...initialPosition,
      lastSpawnId: spawnId,
      locationRevision: 0,
      worldRevision,
      updatedAt: now,
    });
  }

  if (
    originalSave.currentAreaId === undefined ||
    originalSave.currentSpawnId === undefined ||
    originalSave.worldRevision === undefined ||
    originalSave.schemaVersion < WORLD_SCHEMA_VERSION
  ) {
    await ctx.db.patch(originalSave._id, {
      currentAreaId: areaId,
      currentSpawnId: spawnId,
      worldRevision,
      schemaVersion: Math.max(originalSave.schemaVersion, WORLD_SCHEMA_VERSION),
      updatedAt: now,
    });
  }
  const save = await ctx.db.get("gameSaves", originalSave._id);
  if (!save) fail("SAVE_NOT_FOUND", "Save disappeared during world initialization");
  return save;
}

async function readWorldState(
  ctx: Pick<QueryCtx, "db"> | Pick<MutationCtx, "db">,
  save: Doc<"gameSaves">,
) {
  const initialized =
    save.currentAreaId !== undefined &&
    save.currentSpawnId !== undefined &&
    save.worldRevision !== undefined;
  const areaId = save.currentAreaId ?? "mosslight_terrace";
  const spawnId = save.currentSpawnId ?? WORLD_AREA_REGISTRY[areaId].defaultSpawnId;
  const location = await getLocation(ctx, save._id, areaId);
  const progressRows = await ctx.db
    .query("areaProgress")
    .withIndex("by_save_id_and_area_id", (q) => q.eq("saveId", save._id))
    .take(PLAYABLE_AREA_IDS.length);
  const unlockedAreaIds =
    progressRows.length === 0
      ? (["mosslight_terrace", "reedwake_crossing"] as PlayableAreaId[])
      : progressRows.filter((row) => row.unlocked).map((row) => row.areaId);
  const reedwakeProgress = progressRows.find((row) => row.areaId === "reedwake_crossing");
  const progressFlags: ("met_olo" | "glassway_marker_tuned")[] = [];
  if (reedwakeProgress?.oloIntroduced) progressFlags.push("met_olo");
  if (reedwakeProgress?.glasswayTuned) progressFlags.push("glassway_marker_tuned");
  const fallbackPosition =
    areaId === "mosslight_terrace"
      ? clampPosition(areaId, save.player)
      : spawnPosition(requireSpawn(areaId, spawnId));
  return {
    initialized,
    areaId,
    spawnId,
    worldRevision: save.worldRevision ?? 0,
    locationRevision: location?.locationRevision ?? 0,
    position: location
      ? { x: location.x, y: location.y, facing: location.facing }
      : fallbackPosition,
    unlockedAreaIds,
    progressFlags,
  };
}

async function upsertLocation(
  ctx: MutationCtx,
  input: {
    saveId: Doc<"gameSaves">["_id"];
    areaId: PlayableAreaId;
    position: Position;
    spawnId: string;
    worldRevision: number;
    now: number;
    expectedLocationRevision?: number;
  },
) {
  const existing = await getLocation(ctx, input.saveId, input.areaId);
  const currentLocationRevision = existing?.locationRevision ?? 0;
  if (
    input.expectedLocationRevision !== undefined &&
    input.expectedLocationRevision !== currentLocationRevision
  ) {
    fail("STALE_LOCATION_REVISION", "Location update was superseded by a newer write");
  }
  const locationRevision = (existing?.locationRevision ?? -1) + 1;
  if (existing) {
    await ctx.db.patch(existing._id, {
      ...input.position,
      lastSpawnId: input.spawnId,
      locationRevision,
      worldRevision: input.worldRevision,
      updatedAt: input.now,
    });
  } else {
    await ctx.db.insert("playerLocations", {
      saveId: input.saveId,
      areaId: input.areaId,
      ...input.position,
      lastSpawnId: input.spawnId,
      locationRevision,
      worldRevision: input.worldRevision,
      updatedAt: input.now,
    });
  }
  return locationRevision;
}

function transitionResult(portal: PortalDefinition, worldRevision: number): TransitionResult {
  const spawn = requireSpawn(portal.destinationAreaId, portal.destinationSpawnId);
  return {
    areaId: portal.destinationAreaId,
    spawnId: spawn.id,
    worldRevision,
    position: spawnPosition(spawn),
  };
}

function receiptResult(receipt: Doc<"worldTransitionReceipts">): TransitionResult {
  return {
    areaId: receipt.resultAreaId,
    spawnId: receipt.resultSpawnId,
    worldRevision: receipt.resultWorldRevision,
    position: {
      x: receipt.resultX,
      y: receipt.resultY,
      facing: receipt.resultFacing,
    },
  };
}

async function pruneTransitionReceipts(
  ctx: MutationCtx,
  saveId: Doc<"gameSaves">["_id"],
  now: number,
) {
  const receipts = await ctx.db
    .query("worldTransitionReceipts")
    .withIndex("by_save_id_and_created_at", (q) => q.eq("saveId", saveId))
    .order("asc")
    .take(MAX_TRANSITION_RECEIPTS_PER_SAVE + 1);
  const expired = receipts.filter((receipt) => receipt.expiresAt <= now);
  const active = receipts.filter((receipt) => receipt.expiresAt > now);
  const activeExcess = Math.max(0, active.length - (MAX_TRANSITION_RECEIPTS_PER_SAVE - 1));
  await Promise.all([
    ...expired.map((receipt) => ctx.db.delete(receipt._id)),
    ...active.slice(0, activeExcess).map((receipt) => ctx.db.delete(receipt._id)),
  ]);
}

export const getState = query({
  args: { playerKey: v.string() },
  returns: worldStateValidator,
  handler: async (ctx, args) => {
    validatePlayerKey(args.playerKey);
    const save = await requireSave(ctx, args.playerKey);
    return await readWorldState(ctx, save);
  },
});

export const ensureState = mutation({
  args: { playerKey: v.string() },
  returns: worldStateValidator,
  handler: async (ctx, args) => {
    validatePlayerKey(args.playerKey);
    const originalSave = await requireSave(ctx, args.playerKey);
    const save = await ensureWorldRows(ctx, originalSave);
    return await readWorldState(ctx, save);
  },
});

export const updateLocation = mutation({
  args: {
    playerKey: v.string(),
    areaId: playableAreaIdValidator,
    worldRevision: v.number(),
    x: v.number(),
    y: v.number(),
    facing: facingValidator,
    expectedLocationRevision: v.number(),
  },
  returns: updateLocationResultValidator,
  handler: async (ctx, args) => {
    validatePlayerKey(args.playerKey);
    validateRevision(args.worldRevision);
    validateLocationRevision(args.expectedLocationRevision);
    const originalSave = await requireSave(ctx, args.playerKey);
    const save = await ensureWorldRows(ctx, originalSave);
    if (save.currentAreaId !== args.areaId) {
      fail("STALE_AREA", "Location update does not belong to the current area");
    }
    if (save.worldRevision !== args.worldRevision) {
      fail("STALE_WORLD_REVISION", "Location update belongs to an earlier area visit");
    }
    const position = clampPosition(args.areaId, args);
    const now = Date.now();
    const locationRevision = await upsertLocation(ctx, {
      saveId: save._id,
      areaId: args.areaId,
      position,
      spawnId: save.currentSpawnId ?? WORLD_AREA_REGISTRY[args.areaId].defaultSpawnId,
      worldRevision: args.worldRevision,
      now,
      expectedLocationRevision: args.expectedLocationRevision,
    });
    if (args.areaId === "mosslight_terrace") {
      await ctx.db.patch(save._id, {
        player: position,
        revision: save.revision + 1,
        updatedAt: now,
      });
    }
    return { areaId: args.areaId, worldRevision: args.worldRevision, locationRevision, position };
  },
});

export const enterPortal = mutation({
  args: {
    playerKey: v.string(),
    transitionId: v.string(),
    fromAreaId: playableAreaIdValidator,
    portalId: v.string(),
    worldRevision: v.number(),
  },
  returns: transitionResultValidator,
  handler: async (ctx, args) => {
    validatePlayerKey(args.playerKey);
    validateTransitionId(args.transitionId);
    validateRevision(args.worldRevision);
    const originalSave = await requireSave(ctx, args.playerKey);
    const save = await ensureWorldRows(ctx, originalSave);
    const now = Date.now();

    const existingReceipt = await getTransitionReceipt(ctx, save._id, args.transitionId);
    if (existingReceipt && existingReceipt.expiresAt > now) {
      if (
        existingReceipt.fromAreaId !== args.fromAreaId ||
        existingReceipt.portalId !== args.portalId ||
        existingReceipt.requestWorldRevision !== args.worldRevision
      ) {
        fail("TRANSITION_ID_CONFLICT", "Transition ID is bound to another portal request");
      }
      return receiptResult(existingReceipt);
    }
    if (existingReceipt) {
      await ctx.db.delete(existingReceipt._id);
    }
    if (save.currentAreaId !== args.fromAreaId) {
      fail("STALE_AREA", "Portal request does not start in the current area");
    }
    if (save.worldRevision !== args.worldRevision) {
      fail("STALE_WORLD_REVISION", "Portal request belongs to an earlier area visit");
    }
    const portal = requirePortal(args.fromAreaId, args.portalId);
    const sourceProgress = await getAreaProgress(ctx, save._id, args.fromAreaId);
    if (portal.requiredFlag === "glassway_tuned" && !sourceProgress?.glasswayTuned) {
      fail("PORTAL_REQUIREMENT_NOT_MET", "The Glassway must be tuned before this route opens");
    }
    const destinationProgress = await getAreaProgress(ctx, save._id, portal.destinationAreaId);
    if (!destinationProgress?.unlocked) {
      fail("AREA_LOCKED", "Destination area is still locked");
    }
    const openFishingAttempt = await ctx.db
      .query("fishingAttempts")
      .withIndex("by_save_id_and_status", (q) => q.eq("saveId", save._id).eq("status", "open"))
      .take(1);
    if (openFishingAttempt.length > 0) {
      fail("FISHING_ATTEMPT_OPEN", "Finish or abandon the active fishing attempt before traveling");
    }

    const nextWorldRevision = args.worldRevision + 1;
    const result = transitionResult(portal, nextWorldRevision);
    await upsertLocation(ctx, {
      saveId: save._id,
      areaId: result.areaId,
      position: result.position,
      spawnId: result.spawnId,
      worldRevision: nextWorldRevision,
      now,
    });
    await pruneTransitionReceipts(ctx, save._id, now);
    await ctx.db.insert("worldTransitionReceipts", {
      saveId: save._id,
      transitionId: args.transitionId,
      fromAreaId: args.fromAreaId,
      portalId: args.portalId,
      requestWorldRevision: args.worldRevision,
      resultAreaId: result.areaId,
      resultSpawnId: result.spawnId,
      resultWorldRevision: result.worldRevision,
      resultX: result.position.x,
      resultY: result.position.y,
      resultFacing: result.position.facing,
      createdAt: now,
      expiresAt: now + TRANSITION_RECEIPT_TTL_MS,
    });
    await ctx.db.patch(destinationProgress._id, { lastVisitDay: save.day, updatedAt: now });
    await ctx.db.patch(save._id, {
      currentAreaId: result.areaId,
      currentSpawnId: result.spawnId,
      worldRevision: nextWorldRevision,
      revision: save.revision + 1,
      updatedAt: now,
    });
    return result;
  },
});

export const performInteraction = mutation({
  args: {
    playerKey: v.string(),
    areaId: playableAreaIdValidator,
    interactionId: worldInteractionIdValidator,
    worldRevision: v.number(),
  },
  returns: interactionResultValidator,
  handler: async (ctx, args) => {
    validatePlayerKey(args.playerKey);
    validateRevision(args.worldRevision);
    const originalSave = await requireSave(ctx, args.playerKey);
    const save = await ensureWorldRows(ctx, originalSave);
    if (save.currentAreaId !== args.areaId) {
      fail("STALE_AREA", "Interaction does not belong to the current area");
    }
    if (save.worldRevision !== args.worldRevision) {
      fail("STALE_WORLD_REVISION", "Interaction belongs to an earlier area visit");
    }
    if (args.areaId !== "reedwake_crossing") {
      fail("INTERACTION_NOT_AVAILABLE", "That interaction is not available in this area");
    }
    const reedwake = await getAreaProgress(ctx, save._id, "reedwake_crossing");
    if (!reedwake) fail("WORLD_NOT_INITIALIZED", "Reedwake progress is missing");
    const now = Date.now();
    if (args.interactionId === "olo_intro") {
      if (reedwake.oloIntroduced) {
        return {
          interactionId: args.interactionId,
          status: "already_completed" as const,
          unlockedAreaId: null,
        };
      }
      await ctx.db.patch(reedwake._id, { oloIntroduced: true, updatedAt: now });
      return {
        interactionId: args.interactionId,
        status: "completed" as const,
        unlockedAreaId: null,
      };
    }

    if (!reedwake.oloIntroduced) {
      fail("INTERACTION_PREREQUISITE", "Speak with Olo before tuning the Glassway marker");
    }
    const siltglass = await getAreaProgress(ctx, save._id, "siltglass_conservatory");
    if (!siltglass) fail("WORLD_NOT_INITIALIZED", "Siltglass progress is missing");
    if (reedwake.glasswayTuned && siltglass.unlocked) {
      return {
        interactionId: args.interactionId,
        status: "already_completed" as const,
        unlockedAreaId: "siltglass_conservatory" as const,
      };
    }
    await ctx.db.patch(reedwake._id, { glasswayTuned: true, updatedAt: now });
    await ctx.db.patch(siltglass._id, {
      unlocked: true,
      unlockedAtDay: siltglass.unlockedAtDay ?? save.day,
      updatedAt: now,
    });
    return {
      interactionId: args.interactionId,
      status: "completed" as const,
      unlockedAreaId: "siltglass_conservatory" as const,
    };
  },
});
