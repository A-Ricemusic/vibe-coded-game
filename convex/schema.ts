import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const facing = v.union(v.literal("up"), v.literal("down"), v.literal("left"), v.literal("right"));

export default defineSchema({
  gameSaves: defineTable({
    playerKey: v.string(),
    schemaVersion: v.number(),
    revision: v.number(),
    day: v.number(),
    stamina: v.number(),
    coins: v.number(),
    player: v.object({
      x: v.number(),
      y: v.number(),
      facing,
    }),
    inventory: v.array(v.object({ itemId: v.string(), quantity: v.number() })),
    plots: v.array(
      v.object({
        plotId: v.number(),
        cropId: v.optional(v.string()),
        stage: v.number(),
        wateredToday: v.boolean(),
      }),
    ),
    beaconRelit: v.boolean(),
    updatedAt: v.number(),
  }).index("by_player_key", ["playerKey"]),
});
