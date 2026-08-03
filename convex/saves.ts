import { v } from "convex/values";
import { clampPlayerPosition } from "../src/domain/gameRules";
import { mutation, query } from "./_generated/server";

const facingValidator = v.union(
  v.literal("up"),
  v.literal("down"),
  v.literal("left"),
  v.literal("right"),
);

export const load = query({
  args: { playerKey: v.string() },
  handler: async (ctx, { playerKey }) =>
    await ctx.db
      .query("gameSaves")
      .withIndex("by_player_key", (q) => q.eq("playerKey", playerKey))
      .unique(),
});

export const ensure = mutation({
  args: { playerKey: v.string() },
  handler: async (ctx, { playerKey }) => {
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
  handler: async (ctx, { playerKey, x, y, facing }) => {
    const save = await ctx.db
      .query("gameSaves")
      .withIndex("by_player_key", (q) => q.eq("playerKey", playerKey))
      .unique();

    if (!save) throw new Error("Save not found");
    const player = clampPlayerPosition({ x, y, facing });

    await ctx.db.patch(save._id, {
      player,
      updatedAt: Date.now(),
    });
  },
});
