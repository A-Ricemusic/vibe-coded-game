import { describe, expect, it } from "vitest";
import {
  BETWEEN_PHRASE_PAUSE_MS,
  FISH_CATALOG,
  applyPhraseScore,
  deterministicShuffle,
  generateEncounterPhrase,
  intervalsFromTimestamps,
  seededInteger,
  seededUnit,
  scoreRelativeIntervals,
  validateFishingTranscript,
} from "./index";

describe("relative interval oracle", () => {
  it("implements the numeric perfect/good/close/miss thresholds", () => {
    const score = scoreRelativeIntervals({
      difficulty: 0,
      callIntervalsMs: [1_000, 1_000, 1_000, 1_000],
      playerIntervalsMs: [1_060, 1_144, 1_240, 1_241],
    });
    expect(score.intervalGrades).toEqual(["perfect", "good", "close", "miss"]);
    expect(score.intervalPoints).toEqual([10, 8, 5, 0]);
    expect(score.rank).toBe("miss");
    expect(score.timingHarmonyGain).toBe(23);
  });

  it("ignores first-tap latency by grading only relative intervals", () => {
    const callIntervals = intervalsFromTimestamps([0, 600, 1_300, 2_100]);
    const immediate = intervalsFromTimestamps([50, 650, 1_350, 2_150]);
    const delayed = intervalsFromTimestamps([9_000, 9_600, 10_300, 11_100]);
    expect(
      scoreRelativeIntervals({
        difficulty: 2,
        callIntervalsMs: callIntervals,
        playerIntervalsMs: immediate,
      }),
    ).toEqual(
      scoreRelativeIntervals({
        difficulty: 2,
        callIntervalsMs: callIntervals,
        playerIntervalsMs: delayed,
      }),
    );
  });

  it("applies the published timing-only Harmony oracle without an alignment penalty", () => {
    const perfect = scoreRelativeIntervals({
      difficulty: 1,
      callIntervalsMs: [600, 700],
      playerIntervalsMs: [600, 700],
    });
    const aligned = applyPhraseScore({ harmony: 50, fray: 10 }, perfect, {
      alignmentPermille: 1_000,
    });
    const misaligned = applyPhraseScore({ harmony: 50, fray: 10 }, perfect, {
      alignmentPermille: 0,
    });
    expect(aligned).toEqual({ harmony: 90, fray: 2 });
    expect(misaligned).toEqual(aligned);
  });

  it("keeps the planned pause separate from species beat floors", () => {
    expect(BETWEEN_PHRASE_PAUSE_MS).toBe(650);
    expect(FISH_CATALOG.every((species) => species.minBeatIntervalMs < 650)).toBe(true);
  });
});

describe("seeded encounter randomness", () => {
  it("is stable, bounded, and does not mutate authored input", () => {
    const source = ["reed", "rain", "root", "halo"] as const;
    expect(seededUnit("same-seed")).toBe(seededUnit("same-seed"));
    expect(seededUnit("same-seed")).toBeGreaterThanOrEqual(0);
    expect(seededUnit("same-seed")).toBeLessThan(1);
    expect(seededInteger("integer-seed", 3, 7)).toBeGreaterThanOrEqual(3);
    expect(seededInteger("integer-seed", 3, 7)).toBeLessThanOrEqual(7);
    expect(deterministicShuffle(source, "shuffle-seed")).toEqual(
      deterministicShuffle(source, "shuffle-seed"),
    );
    expect(source).toEqual(["reed", "rain", "root", "halo"]);
  });
});

describe("bounded transcript validation", () => {
  it("recomputes a valid landed result without trusting species or rewards from the client", () => {
    const species = FISH_CATALOG[0];
    const phrases = [0, 1, 2].map((phraseIndex) => {
      const phrase = generateEncounterPhrase(species, phraseIndex, "attempt-seed");
      return { phraseIndex, tapIntervalsMs: phrase.beatIntervalsMs, alignmentPermille: 1_000 };
    });
    const validation = validateFishingTranscript(
      { durationMs: 20_000, outcome: "landed", reason: "harmony", phrases },
      species,
      "attempt-seed",
    );
    expect(validation.valid).toBe(true);
    expect(validation.landed).toBe(true);
    expect(validation.meters.harmony).toBe(100);
    expect(validation.qualityPermille).toBe(1_000);
  });

  it("rejects forged outcome, unsafe timing, and malformed phrase order", () => {
    const species = FISH_CATALOG[1];
    const validation = validateFishingTranscript(
      {
        durationMs: 20,
        outcome: "landed",
        reason: "harmony",
        phrases: [{ phraseIndex: 3, tapIntervalsMs: [99_999], alignmentPermille: 1_500 }],
      },
      species,
      "attempt-seed",
    );
    expect(validation.valid).toBe(false);
    expect(validation.issues).toEqual(
      expect.arrayContaining([
        "duration_out_of_bounds",
        "phrase_index_out_of_sequence",
        "alignment_out_of_bounds",
        "tap_intervals_out_of_bounds",
        "outcome_does_not_match_oracle",
      ]),
    );
  });

  it("accepts a bounded zero-phrase missed bite", () => {
    const validation = validateFishingTranscript(
      { durationMs: 2_000, outcome: "escaped", reason: "missed_bite", phrases: [] },
      FISH_CATALOG[0],
      "missed-bite-seed",
    );
    expect(validation).toMatchObject({ valid: true, landed: false });
  });

  it("rejects phrases appended after Harmony or Fray reaches a terminal meter", () => {
    const species = FISH_CATALOG[0];
    const phrases = [0, 1, 2, 3].map((phraseIndex) => {
      const phrase = generateEncounterPhrase(species, phraseIndex, "terminal-seed");
      return { phraseIndex, tapIntervalsMs: phrase.beatIntervalsMs, alignmentPermille: 1_000 };
    });
    const validation = validateFishingTranscript(
      { durationMs: 20_000, outcome: "landed", reason: "harmony", phrases },
      species,
      "terminal-seed",
    );
    expect(validation.valid).toBe(false);
    expect(validation.issues).toContain("phrases_after_terminal");
  });

  it("canonically lands a Story encounter at phrase cap using the phrase_cap reason", () => {
    const species = FISH_CATALOG.find((candidate) => candidate.phraseCap === 5);
    expect(species).toBeDefined();
    if (!species) return;
    const phrases = Array.from({ length: species.phraseCap }, (_, phraseIndex) => {
      const phrase = generateEncounterPhrase(species, phraseIndex, "story-cap-seed");
      return {
        phraseIndex,
        tapIntervalsMs: phrase.beatIntervalsMs.map((interval) => interval + 1_000),
        alignmentPermille: 0,
      };
    });
    const validation = validateFishingTranscript(
      { durationMs: 30_000, outcome: "landed", reason: "phrase_cap", phrases },
      species,
      "story-cap-seed",
      { storyMode: true, toleranceMultiplier: 1.8 },
    );
    expect(validation).toMatchObject({ valid: true, landed: true });
    expect(validation.meters.harmony).toBeLessThan(100);
  });

  it("requires the fray reason when the final submitted phrase fills Fray", () => {
    const species = FISH_CATALOG.find((candidate) => candidate.phraseCap === 7);
    expect(species).toBeDefined();
    if (!species) return;
    const phrases = Array.from({ length: species.phraseCap }, (_, phraseIndex) => {
      const phrase = generateEncounterPhrase(species, phraseIndex, "fray-terminal-seed");
      return {
        phraseIndex,
        tapIntervalsMs: phrase.beatIntervalsMs.map((interval) => interval + 1_000),
        alignmentPermille: 0,
      };
    });
    const transcript = { durationMs: 30_000, outcome: "escaped" as const, phrases };

    for (const reason of ["phrase_cap", "let_go"] as const) {
      const validation = validateFishingTranscript(
        { ...transcript, reason },
        species,
        "fray-terminal-seed",
      );
      expect(validation.meters.fray).toBe(100);
      expect(validation.valid).toBe(false);
      expect(validation.issues).toContain("outcome_does_not_match_oracle");
    }

    expect(
      validateFishingTranscript({ ...transcript, reason: "fray" }, species, "fray-terminal-seed"),
    ).toMatchObject({ valid: true, landed: false, meters: { fray: 100 } });
  });

  it("keeps non-terminal phrase_cap and let_go escapes valid", () => {
    const cappedSpecies = FISH_CATALOG.find((candidate) => candidate.phraseCap === 5);
    expect(cappedSpecies).toBeDefined();
    if (!cappedSpecies) return;
    const cappedPhrases = Array.from({ length: cappedSpecies.phraseCap }, (_, phraseIndex) => {
      const phrase = generateEncounterPhrase(cappedSpecies, phraseIndex, "valid-cap-seed");
      return {
        phraseIndex,
        tapIntervalsMs: phrase.beatIntervalsMs.map((interval) => interval + 1_000),
        alignmentPermille: 0,
      };
    });
    expect(
      validateFishingTranscript(
        {
          durationMs: 25_000,
          outcome: "escaped",
          reason: "phrase_cap",
          phrases: cappedPhrases,
        },
        cappedSpecies,
        "valid-cap-seed",
      ),
    ).toMatchObject({ valid: true, landed: false, meters: { fray: 80 } });

    const letGoSpecies = FISH_CATALOG[0];
    const firstPhrase = generateEncounterPhrase(letGoSpecies, 0, "valid-let-go-seed");
    expect(
      validateFishingTranscript(
        {
          durationMs: 5_000,
          outcome: "escaped",
          reason: "let_go",
          phrases: [
            {
              phraseIndex: 0,
              tapIntervalsMs: firstPhrase.beatIntervalsMs.map((interval) => interval + 1_000),
              alignmentPermille: 0,
            },
          ],
        },
        letGoSpecies,
        "valid-let-go-seed",
      ),
    ).toMatchObject({ valid: true, landed: false, meters: { fray: 16 } });
  });
});
