import { ConvexError, v } from "convex/values";
import { clampPlayerPosition } from "../src/domain/gameRules";
import { mutation, query } from "./_generated/server";
import { facingValidator, gameSaveValidator } from "./model/validators";

const MAX_PLAYER_KEY_LENGTH = 128;

function validatePlayerKey(playerKey: string) {
  if (playerKey.trim().length === 0 || playerKey.length > MAX_PLAYER_KEY_LENGTH) {
    throw new ConvexError({ code: "INVALID_PLAYER_KEY", message: "Invalid player key" });
  }
}

function validatePositionCoordinate(value: number) {
  if (!Number.isFinite(value)) {
    throw new ConvexError({ code: "INVALID_POSITION", message: "Position must be finite" });
  }
}

export const load = query({
  args: { playerKey: v.string() },
  returns: v.union(gameSaveValidator, v.null()),
  handler: async (ctx, { playerKey }) => {
    validatePlayerKey(playerKey);

    return await ctx.db
      .query("gameSaves")
      .withIndex("by_player_key", (q) => q.eq("playerKey", playerKey))
      .unique();
  },
});

export const ensure = mutation({
  args: { playerKey: v.string() },
  returns: v.id("gameSaves"),
  handler: async (ctx, { playerKey }) => {
    validatePlayerKey(playerKey);

    const existing = await ctx.db
      .query("gameSaves")
      .withIndex("by_player_key", (q) => q.eq("playerKey", playerKey))
      .unique();

    if (existing) return existing._id;

    return await ctx.db.insert("gameSaves", {
      playerKey,
      schemaVersion: 1,
      revision: 0,
      day: 1,
      stamina: 10,
      coins: 24,
      player: { x: 384, y: 320, facing: "down" },
      inventory: [{ itemId: "mistleaf_seed", quantity: 3 }],
      plots: Array.from({ length: 12 }, (_, plotId) => ({
        plotId,
        stage: 0,
        wateredToday: false,
      })),
      beaconRelit: false,
      updatedAt: Date.now(),
    });
  },
});

export const updatePosition = mutation({
  args: {
    playerKey: v.string(),
    x: v.number(),
    y: v.number(),
    facing: facingValidator,
  },
  returns: v.null(),
  handler: async (ctx, { playerKey, x, y, facing }) => {
    validatePlayerKey(playerKey);
    validatePositionCoordinate(x);
    validatePositionCoordinate(y);

    const save = await ctx.db
      .query("gameSaves")
      .withIndex("by_player_key", (q) => q.eq("playerKey", playerKey))
      .unique();

    if (!save) {
      throw new ConvexError({ code: "SAVE_NOT_FOUND", message: "Save not found" });
    }
    const player = clampPlayerPosition({ x, y, facing });

    await ctx.db.patch(save._id, {
      player,
      revision: save.revision + 1,
      updatedAt: Date.now(),
    });

    return null;
  },
});
