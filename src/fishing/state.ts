import { applyPhraseScore } from "./encounter";
import type {
  CanonicalFishingResult,
  Disposition,
  FishSpecies,
  HarmonyFray,
  InvitationMotion,
  PhraseScore,
} from "./types";

export type CastTarget = { readonly habitatId: string; readonly x: number; readonly y: number };

export type FishingState =
  | { readonly kind: "IDLE" }
  | { readonly kind: "AIMING" }
  | { readonly kind: "INVITATION"; readonly target: CastTarget }
  | {
      readonly kind: "REQUESTING_ENCOUNTER";
      readonly target: CastTarget;
      readonly attemptId: string;
      readonly invitation: InvitationMotion;
    }
  | {
      readonly kind: "WAITING";
      readonly attemptId: string;
      readonly invitation: InvitationMotion;
      readonly species: FishSpecies;
      readonly seed: string | number;
      readonly biteDelayMs: number;
    }
  | {
      readonly kind: "BITE_ALERT";
      readonly attemptId: string;
      readonly invitation: InvitationMotion;
      readonly species: FishSpecies;
      readonly seed: string | number;
    }
  | {
      readonly kind: "CHORUS_INTRO" | "FISH_CALL" | "PLAYER_ECHO";
      readonly attemptId: string;
      readonly invitation: InvitationMotion;
      readonly species: FishSpecies;
      readonly seed: string | number;
      readonly phraseIndex: number;
      readonly meters: HarmonyFray;
    }
  | {
      readonly kind: "PHRASE_RESULT";
      readonly attemptId: string;
      readonly invitation: InvitationMotion;
      readonly species: FishSpecies;
      readonly seed: string | number;
      readonly phraseIndex: number;
      readonly meters: HarmonyFray;
      readonly rank: PhraseScore["rank"];
      readonly next: "FISH_CALL" | "LANDING" | "ESCAPED";
    }
  | {
      readonly kind: "LANDING" | "OUTCOME_CHOICE";
      readonly attemptId: string;
      readonly invitation: InvitationMotion;
      readonly species: FishSpecies;
      readonly seed: string | number;
      readonly meters: HarmonyFray;
    }
  | {
      readonly kind: "ESCAPED";
      readonly attemptId: string;
      readonly invitation: InvitationMotion;
      readonly species: FishSpecies;
      readonly seed: string | number;
      readonly meters: HarmonyFray;
      readonly reason: "missed_bite" | "fray" | "phrase_cap" | "let_go";
    }
  | {
      readonly kind: "COMMITTING";
      readonly attemptId: string;
      readonly invitation: InvitationMotion;
      readonly species: FishSpecies;
      readonly meters: HarmonyFray;
      readonly requestedDisposition: Disposition;
    }
  | {
      readonly kind: "RESULT";
      readonly species: FishSpecies;
      readonly result: CanonicalFishingResult;
    };

export type FishingAction =
  | { readonly type: "BEGIN_AIMING" }
  | {
      readonly type: "HYDRATE_RECOVERY";
      readonly recovery: {
        readonly attemptId: string;
        readonly invitation: InvitationMotion;
        readonly species: FishSpecies;
        readonly seed: string | number;
        readonly biteDelayMs: number;
      };
    }
  | { readonly type: "CANCEL" }
  | { readonly type: "LOCK_CAST"; readonly target: CastTarget }
  | {
      readonly type: "REQUEST_ENCOUNTER";
      readonly attemptId: string;
      readonly invitation: InvitationMotion;
    }
  | {
      readonly type: "ENCOUNTER_READY";
      readonly attemptId: string;
      readonly species: FishSpecies;
      readonly seed: string | number;
      readonly biteDelayMs: number;
    }
  | { readonly type: "BITE_DUE" }
  | { readonly type: "ABANDON_SUCCEEDED"; readonly attemptId: string }
  | { readonly type: "HOOK_BITE" }
  | { readonly type: "MISSED_BITE" }
  | { readonly type: "INTRO_COMPLETE" }
  | { readonly type: "CALL_COMPLETE" }
  | { readonly type: "REPLAY_CALL" }
  | {
      readonly type: "SUBMIT_PHRASE";
      readonly score: PhraseScore;
      readonly alignmentPermille: number;
      readonly frayGainMultiplier?: number;
      readonly frayRecoveryMultiplier?: number;
      readonly storyMode?: boolean;
    }
  | { readonly type: "ADVANCE_AFTER_PHRASE" }
  | { readonly type: "LANDING_COMPLETE" }
  | { readonly type: "LET_GO" }
  | { readonly type: "CHOOSE_OUTCOME"; readonly disposition: Disposition }
  | { readonly type: "COMMIT_ESCAPE" }
  | { readonly type: "COMMIT_SUCCEEDED"; readonly result: CanonicalFishingResult }
  | { readonly type: "RECOVERY_ABORTED" }
  | { readonly type: "ACK_RESULT" };

export function createInitialFishingState(): FishingState {
  return { kind: "IDLE" };
}

function activePhraseState(
  kind: "CHORUS_INTRO" | "FISH_CALL" | "PLAYER_ECHO",
  state: Extract<
    FishingState,
    { readonly kind: "BITE_ALERT" | "CHORUS_INTRO" | "FISH_CALL" | "PLAYER_ECHO" | "PHRASE_RESULT" }
  >,
  phraseIndex: number,
  meters: HarmonyFray,
): FishingState {
  return {
    kind,
    attemptId: state.attemptId,
    invitation: state.invitation,
    species: state.species,
    seed: state.seed,
    phraseIndex,
    meters,
  };
}

function escapedState(
  state: Extract<
    FishingState,
    { readonly kind: "BITE_ALERT" | "CHORUS_INTRO" | "FISH_CALL" | "PLAYER_ECHO" | "PHRASE_RESULT" }
  >,
  reason: Extract<FishingState, { readonly kind: "ESCAPED" }>["reason"],
): FishingState {
  return {
    kind: "ESCAPED",
    attemptId: state.attemptId,
    invitation: state.invitation,
    species: state.species,
    seed: state.seed,
    meters: "meters" in state ? state.meters : { harmony: 0, fray: 0 },
    reason,
  };
}

export function fishingReducer(state: FishingState, action: FishingAction): FishingState {
  switch (action.type) {
    case "HYDRATE_RECOVERY":
      return state.kind === "IDLE"
        ? {
            kind: "WAITING",
            attemptId: action.recovery.attemptId,
            invitation: action.recovery.invitation,
            species: action.recovery.species,
            seed: action.recovery.seed,
            biteDelayMs: action.recovery.biteDelayMs,
          }
        : state;
    case "BEGIN_AIMING":
      return state.kind === "IDLE" ? { kind: "AIMING" } : state;
    case "CANCEL":
      return state.kind === "AIMING"
        ? { kind: "IDLE" }
        : state.kind === "INVITATION"
          ? { kind: "AIMING" }
          : state;
    case "LOCK_CAST":
      return state.kind === "AIMING" ? { kind: "INVITATION", target: action.target } : state;
    case "REQUEST_ENCOUNTER":
      return state.kind === "INVITATION"
        ? {
            kind: "REQUESTING_ENCOUNTER",
            target: state.target,
            attemptId: action.attemptId,
            invitation: action.invitation,
          }
        : state;
    case "ENCOUNTER_READY":
      return state.kind === "REQUESTING_ENCOUNTER" && action.attemptId === state.attemptId
        ? {
            kind: "WAITING",
            attemptId: state.attemptId,
            invitation: state.invitation,
            species: action.species,
            seed: action.seed,
            biteDelayMs: action.biteDelayMs,
          }
        : state;
    case "BITE_DUE":
      return state.kind === "WAITING"
        ? {
            kind: "BITE_ALERT",
            attemptId: state.attemptId,
            invitation: state.invitation,
            species: state.species,
            seed: state.seed,
          }
        : state;
    case "ABANDON_SUCCEEDED":
      return (state.kind === "REQUESTING_ENCOUNTER" || state.kind === "WAITING") &&
        state.attemptId === action.attemptId
        ? { kind: "IDLE" }
        : state;
    case "HOOK_BITE":
      return state.kind === "BITE_ALERT"
        ? activePhraseState("CHORUS_INTRO", state, 0, { harmony: 0, fray: 0 })
        : state;
    case "MISSED_BITE":
      return state.kind === "BITE_ALERT" ? escapedState(state, "missed_bite") : state;
    case "INTRO_COMPLETE":
      return state.kind === "CHORUS_INTRO"
        ? activePhraseState("FISH_CALL", state, state.phraseIndex, state.meters)
        : state;
    case "CALL_COMPLETE":
      return state.kind === "FISH_CALL"
        ? activePhraseState("PLAYER_ECHO", state, state.phraseIndex, state.meters)
        : state;
    case "REPLAY_CALL":
      return state.kind === "PLAYER_ECHO"
        ? activePhraseState("FISH_CALL", state, state.phraseIndex, state.meters)
        : state;
    case "SUBMIT_PHRASE": {
      if (state.kind !== "PLAYER_ECHO") return state;
      const meters = applyPhraseScore(state.meters, action.score, action);
      const caught = meters.harmony >= 100;
      const frayed = !action.storyMode && meters.fray >= 100;
      const capReached = state.phraseIndex + 1 >= state.species.phraseCap;
      const next =
        caught || (Boolean(action.storyMode) && capReached)
          ? "LANDING"
          : frayed || capReached
            ? "ESCAPED"
            : "FISH_CALL";
      return { ...state, kind: "PHRASE_RESULT", meters, rank: action.score.rank, next };
    }
    case "ADVANCE_AFTER_PHRASE": {
      if (state.kind !== "PHRASE_RESULT") return state;
      if (state.next === "LANDING") {
        return {
          kind: "LANDING",
          attemptId: state.attemptId,
          invitation: state.invitation,
          species: state.species,
          seed: state.seed,
          meters: state.meters,
        };
      }
      if (state.next === "ESCAPED") {
        const reason = state.meters.fray >= 100 ? "fray" : "phrase_cap";
        return escapedState(state, reason);
      }
      return activePhraseState("FISH_CALL", state, state.phraseIndex + 1, state.meters);
    }
    case "LANDING_COMPLETE":
      return state.kind === "LANDING" ? { ...state, kind: "OUTCOME_CHOICE" } : state;
    case "LET_GO":
      return state.kind === "CHORUS_INTRO" ||
        state.kind === "FISH_CALL" ||
        state.kind === "PLAYER_ECHO"
        ? escapedState(state, "let_go")
        : state;
    case "CHOOSE_OUTCOME": {
      if (state.kind !== "OUTCOME_CHOICE") return state;
      if (
        state.species.rarity !== "wonder" &&
        (action.disposition === "photograph_release" || action.disposition === "escaped")
      ) {
        return state;
      }
      const requestedDisposition =
        state.species.rarity === "wonder" ? "photograph_release" : action.disposition;
      return {
        kind: "COMMITTING",
        attemptId: state.attemptId,
        invitation: state.invitation,
        species: state.species,
        meters: state.meters,
        requestedDisposition,
      };
    }
    case "COMMIT_ESCAPE":
      return state.kind === "ESCAPED"
        ? {
            kind: "COMMITTING",
            attemptId: state.attemptId,
            invitation: state.invitation,
            species: state.species,
            meters: state.meters,
            requestedDisposition: "escaped",
          }
        : state;
    case "COMMIT_SUCCEEDED":
      return state.kind === "COMMITTING" &&
        action.result.attemptId === state.attemptId &&
        action.result.speciesId === state.species.id
        ? { kind: "RESULT", species: state.species, result: action.result }
        : state;
    case "RECOVERY_ABORTED":
      return state.kind === "COMMITTING" ? { kind: "IDLE" } : state;
    case "ACK_RESULT":
      return state.kind === "RESULT" ? { kind: "IDLE" } : state;
  }
}
