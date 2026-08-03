import { defineSchema, defineTable } from "convex/server";
import { gameSaveFields } from "./model/validators";

export default defineSchema({
  gameSaves: defineTable(gameSaveFields).index("by_player_key", ["playerKey"]),
});
