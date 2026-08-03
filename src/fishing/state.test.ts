import { describe, expect, it } from "vitest";
import {
  FISH_CATALOG,
  createInitialFishingState,
  fishingReducer,
  scoreRelativeIntervals,
  type FishingAction,
  type FishingState,
} from "./index";

function reduceAll(actions: readonly FishingAction[]): FishingState {
  return actions.reduce(fishingReducer, createInitialFishingState());
}

describe("fishing state reducer", () => {
  const species = FISH_CATALOG[0];
  const setup: readonly FishingAction[] = [
    { type: "BEGIN_AIMING" },
    { type: "LOCK_CAST", target: { habitatId: "terrace_pond", x: 10, y: 20 } },
    { type: "REQUEST_ENCOUNTER", attemptId: "attempt-1", invitation: "drift" },
    {
      type: "ENCOUNTER_READY",
      attemptId: "attempt-1",
      species,
      seed: "seed-1",
      biteDelayMs: 800,
    },
    { type: "BITE_DUE" },
    { type: "HOOK_BITE" },
    { type: "INTRO_COMPLETE" },
    { type: "CALL_COMPLETE" },
  ];

  it("moves through the explicit request and chorus states", () => {
    expect(reduceAll(setup)).toMatchObject({
      kind: "PLAYER_ECHO",
      attemptId: "attempt-1",
      phraseIndex: 0,
      meters: { harmony: 0, fray: 0 },
    });
  });

  it("gives catch precedence when Harmony and Fray would both fill", () => {
    const perfect = scoreRelativeIntervals({
      difficulty: 0,
      callIntervalsMs: [600],
      playerIntervalsMs: [600],
    });
    const echoState = reduceAll(setup);
    if (echoState.kind !== "PLAYER_ECHO") throw new Error("test setup did not reach echo");
    const nearBoth = { ...echoState, meters: { harmony: 80, fray: 100 } };
    const result = fishingReducer(nearBoth, {
      type: "SUBMIT_PHRASE",
      score: perfect,
      alignmentPermille: 1_000,
    });
    expect(result).toMatchObject({ kind: "PHRASE_RESULT", next: "LANDING" });
  });

  it("forces Wonder fish to Photograph & Release", () => {
    const wonder = FISH_CATALOG.find((candidate) => candidate.rarity === "wonder");
    expect(wonder).toBeDefined();
    if (!wonder) return;
    const choice: FishingState = {
      kind: "OUTCOME_CHOICE",
      attemptId: "wonder-1",
      invitation: "still",
      species: wonder,
      seed: "wonder-seed",
      meters: { harmony: 100, fray: 0 },
    };
    expect(fishingReducer(choice, { type: "CHOOSE_OUTCOME", disposition: "keep" })).toMatchObject({
      kind: "COMMITTING",
      requestedDisposition: "photograph_release",
    });
  });

  it("rejects Wonder-only or escape dispositions for ordinary landed fish", () => {
    const ordinary = FISH_CATALOG.find((candidate) => candidate.rarity !== "wonder");
    expect(ordinary).toBeDefined();
    if (!ordinary) return;
    const choice: FishingState = {
      kind: "OUTCOME_CHOICE",
      attemptId: "ordinary-1",
      invitation: "drift",
      species: ordinary,
      seed: "ordinary-seed",
      meters: { harmony: 100, fray: 0 },
    };
    expect(
      fishingReducer(choice, { type: "CHOOSE_OUTCOME", disposition: "photograph_release" }),
    ).toBe(choice);
    expect(fishingReducer(choice, { type: "CHOOSE_OUTCOME", disposition: "escaped" })).toBe(choice);
  });

  it("uses phrase-cap, Fray, and Story terminal guards exactly", () => {
    const echoState = reduceAll(setup);
    if (echoState.kind !== "PLAYER_ECHO") throw new Error("test setup did not reach echo");
    const miss = scoreRelativeIntervals({
      difficulty: echoState.species.difficulty,
      callIntervalsMs: [600],
      playerIntervalsMs: [2_000],
    });
    const capped = { ...echoState, phraseIndex: echoState.species.phraseCap - 1 };
    expect(
      fishingReducer(capped, {
        type: "SUBMIT_PHRASE",
        score: miss,
        alignmentPermille: 0,
      }),
    ).toMatchObject({ kind: "PHRASE_RESULT", next: "ESCAPED" });
    expect(
      fishingReducer(capped, {
        type: "SUBMIT_PHRASE",
        score: miss,
        alignmentPermille: 0,
        storyMode: true,
      }),
    ).toMatchObject({ kind: "PHRASE_RESULT", next: "LANDING" });
    expect(
      fishingReducer(
        { ...echoState, meters: { harmony: 0, fray: 90 } },
        { type: "SUBMIT_PHRASE", score: miss, alignmentPermille: 0 },
      ),
    ).toMatchObject({ kind: "PHRASE_RESULT", next: "ESCAPED", meters: { fray: 100 } });
  });

  it("applies independent Fray gain and recovery accessibility multipliers", () => {
    const echoState = reduceAll(setup);
    if (echoState.kind !== "PLAYER_ECHO") throw new Error("test setup did not reach echo");
    const perfect = scoreRelativeIntervals({
      difficulty: echoState.species.difficulty,
      callIntervalsMs: [600],
      playerIntervalsMs: [600],
    });
    const miss = scoreRelativeIntervals({
      difficulty: echoState.species.difficulty,
      callIntervalsMs: [600],
      playerIntervalsMs: [2_000],
    });
    const active = { ...echoState, meters: { harmony: 0, fray: 40 } };

    expect(
      fishingReducer(active, {
        type: "SUBMIT_PHRASE",
        score: perfect,
        alignmentPermille: 1_000,
        frayGainMultiplier: 0.5,
        frayRecoveryMultiplier: 1.5,
      }),
    ).toMatchObject({ meters: { fray: 28 } });
    expect(
      fishingReducer(active, {
        type: "SUBMIT_PHRASE",
        score: miss,
        alignmentPermille: 0,
        frayGainMultiplier: 0.5,
        frayRecoveryMultiplier: 1.5,
      }),
    ).toMatchObject({ meters: { fray: 48 } });
  });

  it("guards stale encounter and commit acknowledgements", () => {
    const requesting = reduceAll(setup.slice(0, 3));
    const wrongReady = fishingReducer(requesting, {
      type: "ENCOUNTER_READY",
      attemptId: "wrong-attempt",
      species,
      seed: "wrong-seed",
      biteDelayMs: 100,
    });
    expect(wrongReady).toBe(requesting);

    const committing: FishingState = {
      kind: "COMMITTING",
      attemptId: "attempt-1",
      invitation: "drift",
      species,
      meters: { harmony: 100, fray: 0 },
      requestedDisposition: "release",
    };
    const canonical = {
      attemptId: "attempt-1",
      speciesId: species.id,
      rarity: species.rarity,
      disposition: "release",
      caught: true,
      harmony: 100,
      fray: 0,
      qualityPermille: 1_000,
      lengthCm: species.sizeBandCm[0],
      qualityBand: "standard",
      inventoryQuantity: 0,
      favorGranted: species.releaseFavor,
      clueRevealed: false,
      status: "completed",
    } as const;
    expect(
      fishingReducer(committing, {
        type: "COMMIT_SUCCEEDED",
        result: { ...canonical, attemptId: "stale-attempt" },
      }),
    ).toBe(committing);
    expect(
      fishingReducer(committing, {
        type: "COMMIT_SUCCEEDED",
        result: { ...canonical, speciesId: "forged-species" },
      }),
    ).toBe(committing);
    expect(
      fishingReducer(committing, { type: "COMMIT_SUCCEEDED", result: canonical }),
    ).toMatchObject({ kind: "RESULT", result: canonical });
  });

  it("ignores actions that are invalid for the current state", () => {
    const idle = createInitialFishingState();
    expect(fishingReducer(idle, { type: "HOOK_BITE" })).toBe(idle);
    expect(fishingReducer(idle, { type: "ACK_RESULT" })).toBe(idle);
  });

  it("returns to idle only after the matching abandon is acknowledged", () => {
    const requesting = reduceAll(setup.slice(0, 3));
    expect(requesting.kind).toBe("REQUESTING_ENCOUNTER");
    expect(
      fishingReducer(requesting, { type: "ABANDON_SUCCEEDED", attemptId: "stale-attempt" }),
    ).toBe(requesting);
    expect(
      fishingReducer(requesting, { type: "ABANDON_SUCCEEDED", attemptId: "attempt-1" }),
    ).toEqual({ kind: "IDLE" });
  });

  it("follows the complete missed-bite commit path and cannot skip committing", () => {
    const biteAlert = reduceAll(setup.slice(0, 5));
    expect(biteAlert.kind).toBe("BITE_ALERT");
    const escaped = fishingReducer(biteAlert, { type: "MISSED_BITE" });
    expect(escaped).toMatchObject({
      kind: "ESCAPED",
      reason: "missed_bite",
      meters: { harmony: 0, fray: 0 },
    });
    expect(fishingReducer(escaped, { type: "ACK_RESULT" })).toBe(escaped);
    const committing = fishingReducer(escaped, { type: "COMMIT_ESCAPE" });
    expect(committing).toMatchObject({
      kind: "COMMITTING",
      requestedDisposition: "escaped",
    });
    expect(fishingReducer(committing, { type: "CANCEL" })).toBe(committing);
  });

  it("supports only the planned free cancellation transitions", () => {
    const idle = createInitialFishingState();
    const aiming = fishingReducer(idle, { type: "BEGIN_AIMING" });
    expect(fishingReducer(aiming, { type: "CANCEL" })).toEqual({ kind: "IDLE" });
    const invitation = fishingReducer(aiming, {
      type: "LOCK_CAST",
      target: { habitatId: "terrace_pond", x: 4, y: 8 },
    });
    expect(fishingReducer(invitation, { type: "CANCEL" })).toEqual({ kind: "AIMING" });
    const requesting = fishingReducer(invitation, {
      type: "REQUEST_ENCOUNTER",
      attemptId: "cancel-1",
      invitation: "still",
    });
    expect(fishingReducer(requesting, { type: "CANCEL" })).toBe(requesting);
  });

  it("advances non-terminal phrases exactly once and permits Let Go only during chorus play", () => {
    const echoState = reduceAll(setup);
    if (echoState.kind !== "PLAYER_ECHO") throw new Error("test setup did not reach echo");
    const close = scoreRelativeIntervals({
      difficulty: echoState.species.difficulty,
      callIntervalsMs: [600],
      playerIntervalsMs: [600 + (240 - echoState.species.difficulty * 12)],
    });
    const result = fishingReducer(echoState, {
      type: "SUBMIT_PHRASE",
      score: close,
      alignmentPermille: 1_000,
    });
    expect(result).toMatchObject({ kind: "PHRASE_RESULT", next: "FISH_CALL", phraseIndex: 0 });
    const nextCall = fishingReducer(result, { type: "ADVANCE_AFTER_PHRASE" });
    expect(nextCall).toMatchObject({ kind: "FISH_CALL", phraseIndex: 1 });
    expect(fishingReducer(nextCall, { type: "LET_GO" })).toMatchObject({
      kind: "ESCAPED",
      reason: "let_go",
    });
    expect(fishingReducer(result, { type: "LET_GO" })).toBe(result);
  });

  it("hydrates only an idle reducer and replays only a player echo", () => {
    const recovery = {
      attemptId: "recover-1",
      invitation: "skim" as const,
      species,
      seed: "recover-seed",
      biteDelayMs: 450,
    };
    const waiting = fishingReducer(createInitialFishingState(), {
      type: "HYDRATE_RECOVERY",
      recovery,
    });
    expect(waiting).toMatchObject({ kind: "WAITING", ...recovery });
    expect(fishingReducer(waiting, { type: "HYDRATE_RECOVERY", recovery })).toBe(waiting);

    const echoState = reduceAll(setup);
    expect(fishingReducer(echoState, { type: "REPLAY_CALL" })).toMatchObject({
      kind: "FISH_CALL",
      phraseIndex: 0,
      meters: { harmony: 0, fray: 0 },
    });
    expect(fishingReducer(waiting, { type: "REPLAY_CALL" })).toBe(waiting);
  });

  it("permits terminal recovery cleanup only from a stranded commit", () => {
    const idle = createInitialFishingState();
    expect(fishingReducer(idle, { type: "RECOVERY_ABORTED" })).toBe(idle);
    const committing: FishingState = {
      kind: "COMMITTING",
      attemptId: "stranded-1",
      invitation: "still",
      species,
      meters: { harmony: 0, fray: 100 },
      requestedDisposition: "escaped",
    };
    expect(fishingReducer(committing, { type: "RECOVERY_ABORTED" })).toEqual({ kind: "IDLE" });
  });
});
