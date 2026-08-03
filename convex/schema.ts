import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  areaProgressFields,
  fishingAttemptFields,
  fishingCollectionStatsFields,
  fishingDiscoveryFields,
  fishingProfileFields,
  gameSaveFields,
  habitatFishingProgressFields,
  inventoryStackFields,
  playerLocationFields,
  worldTransitionReceiptFields,
} from "./model/validators";

export default defineSchema({
  gameSaves: defineTable(gameSaveFields).index("by_player_key", ["playerKey"]),
  fishingAttempts: defineTable(fishingAttemptFields)
    .index("by_save_id_and_attempt_id", ["saveId", "attemptId"])
    .index("by_save_id_and_status", ["saveId", "status"])
    .index("by_save_id_and_updated_at", ["saveId", "updatedAt"])
    .index("by_status_and_expires_at", ["status", "expiresAt"])
    .index("by_status_and_delete_after", ["status", "deleteAfter"]),
  fishingDiscoveries: defineTable(fishingDiscoveryFields)
    .index("by_save_id_and_species_id", ["saveId", "speciesId"])
    .index("by_save_id", ["saveId"]),
  inventoryStacks: defineTable(inventoryStackFields).index(
    "by_save_id_and_species_id_and_quality_band",
    ["saveId", "speciesId", "qualityBand"],
  ),
  fishingCollectionStats: defineTable(fishingCollectionStatsFields).index("by_save_id", ["saveId"]),
  fishingProfiles: defineTable(fishingProfileFields).index("by_save_id", ["saveId"]),
  habitatFishingProgress: defineTable(habitatFishingProgressFields).index(
    "by_save_id_and_habitat_id",
    ["saveId", "habitatId"],
  ),
  fishingEncounterNonces: defineTable({
    saveId: v.id("gameSaves"),
    createdAt: v.number(),
  }),
  playerLocations: defineTable(playerLocationFields).index("by_save_id_and_area_id", [
    "saveId",
    "areaId",
  ]),
  areaProgress: defineTable(areaProgressFields).index("by_save_id_and_area_id", [
    "saveId",
    "areaId",
  ]),
  worldTransitionReceipts: defineTable(worldTransitionReceiptFields)
    .index("by_save_id_and_transition_id", ["saveId", "transitionId"])
    .index("by_save_id_and_created_at", ["saveId", "createdAt"]),
});
