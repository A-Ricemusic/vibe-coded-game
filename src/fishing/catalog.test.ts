import { describe, expect, it } from "vitest";
import {
  AREA_IDS,
  BEHAVIOR_DEFINITIONS,
  BEHAVIOR_IDS,
  CHALLENGE_IDS,
  FISH_CATALOG,
  INVITATION_MOTIONS,
  LINEAGE_IDS,
  RARITY_IDS,
  applyInvitationWeights,
  buildValidationContexts,
  compileContextPool,
  generateEncounterPhrase,
  selectEncounter,
  validateCatalog,
  validateContextPools,
  validateFishingContext,
} from "./index";

describe("authored fishing catalog", () => {
  it("contains 324 unique, described, stable species", () => {
    expect(FISH_CATALOG).toHaveLength(324);
    expect(new Set(FISH_CATALOG.map((species) => species.id))).toHaveLength(324);
    expect(new Set(FISH_CATALOG.map((species) => species.displayName))).toHaveLength(324);
    expect(new Set(FISH_CATALOG.map((species) => species.ecologyNote))).toHaveLength(324);
    expect(new Set(FISH_CATALOG.map((species) => species.journalPose))).toHaveLength(324);
    expect(new Set(FISH_CATALOG.map((species) => species.soundTokens.join(":")))).toHaveLength(324);
    expect(
      new Set(
        FISH_CATALOG.map(
          (species) => species.requestTags.find((tag) => tag.startsWith("specimen:")) ?? "",
        ),
      ),
    ).toHaveLength(324);
    expect(FISH_CATALOG.every((species) => species.discoveryText === species.ecologyNote)).toBe(
      true,
    );
    expect(FISH_CATALOG.every((species) => species.description.length >= 30)).toBe(true);
    expect(validateCatalog()).toEqual({ valid: true, issues: [] });
  });

  it("matches every planned area, rarity, challenge, and lineage total exactly", () => {
    const areaOracle = {
      mosslight_terrace: 28,
      reedwake_crossing: 56,
      siltglass_conservatory: 32,
      copperrain_steps: 34,
      gloamcap_hollows: 38,
      ternwind_aerie: 30,
      saltmirror_expanse: 48,
      lanternroot_deep: 34,
      halo_reach: 24,
    } as const;
    const rarityOracle = { common: 162, unusual: 98, rare: 48, wonder: 16 } as const;
    const challengeOracle = {
      stillwater: 114,
      rippling: 113,
      quickwater: 65,
      deepwater: 26,
      confluence: 6,
    } as const;
    for (const areaId of AREA_IDS) {
      expect(FISH_CATALOG.filter((species) => species.areaId === areaId)).toHaveLength(
        areaOracle[areaId],
      );
    }
    for (const rarity of RARITY_IDS) {
      expect(FISH_CATALOG.filter((species) => species.rarity === rarity)).toHaveLength(
        rarityOracle[rarity],
      );
    }
    for (const challenge of CHALLENGE_IDS) {
      expect(FISH_CATALOG.filter((species) => species.challenge === challenge)).toHaveLength(
        challengeOracle[challenge],
      );
    }
    for (const lineageId of LINEAGE_IDS) {
      expect(FISH_CATALOG.filter((species) => species.lineageId === lineageId)).toHaveLength(18);
    }
  });

  it("uses all eight accessible behavior voices", () => {
    expect(new Set(FISH_CATALOG.map((species) => species.behaviorId))).toEqual(
      new Set(BEHAVIOR_IDS),
    );
    for (const behavior of Object.values(BEHAVIOR_DEFINITIONS)) {
      expect(behavior.cue.icon).not.toBe("");
      expect(behavior.cue.caption).not.toBe("");
      expect(behavior.cue.audioToken).not.toBe("");
    }
  });

  it("keeps reward bands diverse and independent from accessibility settings", () => {
    for (const rarity of RARITY_IDS) {
      const rewards = new Set(
        FISH_CATALOG.filter((species) => species.rarity === rarity).map(
          (species) => `${species.sellValue}:${species.releaseFavor}`,
        ),
      );
      expect(rewards.size).toBeGreaterThan(10);
    }
  });

  it("keeps all canonical habitat/time contexts between 6 and 12 normalized candidates", () => {
    expect(validateContextPools()).toEqual({ valid: true, issues: [] });
    for (const context of buildValidationContexts()) {
      const pool = compileContextPool(context);
      expect(validateFishingContext(context)).toEqual({ valid: true, issues: [] });
      expect(pool.length).toBeGreaterThanOrEqual(6);
      expect(pool.length).toBeLessThanOrEqual(12);
      expect(pool.reduce((sum, entry) => sum + entry.normalizedWeight, 0)).toBeCloseTo(1, 12);
    }
  });

  it("changes normalized probabilities for every invitation in all canonical contexts", () => {
    for (const context of buildValidationContexts()) {
      const basePool = compileContextPool(context);
      const baseSignature = basePool.map((entry) => entry.normalizedWeight);
      const invitationSignatures = INVITATION_MOTIONS.map((invitation) => {
        const weighted = applyInvitationWeights(basePool, invitation);
        expect(weighted.every((entry) => entry.normalizedWeight > 0)).toBe(true);
        expect(weighted.reduce((sum, entry) => sum + entry.normalizedWeight, 0)).toBeCloseTo(1, 12);
        expect(weighted.map((entry) => entry.normalizedWeight)).not.toEqual(baseSignature);
        expect(selectEncounter({ context, invitation, seed: "fixed" })).toEqual(
          selectEncounter({ context, invitation, seed: "fixed" }),
        );
        return weighted.map((entry) => entry.normalizedWeight.toFixed(14)).join(":");
      });
      expect(new Set(invitationSignatures)).toHaveLength(INVITATION_MOTIONS.length);
    }
  });

  it("generates deterministic 2–5 beat phrases above each authored floor", () => {
    for (const species of FISH_CATALOG) {
      const phrase = generateEncounterPhrase(species, 0, "catalog-check");
      expect(phrase.beatIntervalsMs.length).toBeGreaterThanOrEqual(1);
      expect(phrase.beatIntervalsMs.length).toBeLessThanOrEqual(4);
      expect(
        phrase.beatIntervalsMs.every((interval) => interval >= species.minBeatIntervalMs),
      ).toBe(true);
      expect(phrase).toEqual(generateEncounterPhrase(species, 0, "catalog-check"));
    }
  });
});
