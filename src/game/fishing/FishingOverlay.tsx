import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { ChangeEvent, CSSProperties, MouseEvent, PointerEvent } from "react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { api } from "../../../convex/_generated/api";
import {
  createInitialFishingState,
  FISHING_ACCESSIBILITY_PRESETS,
  fishingReducer,
  generateEncounterPhrase,
  getFishSpecies,
  intervalsFromTimestamps,
  INVITATION_MOTIONS,
  resolveFishingAccessibility,
  scoreRelativeIntervals,
  type Disposition,
  type FishingTranscript,
  type InvitationMotion,
  type PhraseTranscript,
} from "../../fishing";
import { gameEvents } from "../events";
import { worldEvents, type FishingEdgeState } from "../world/worldEvents";
import {
  alignmentTarget,
  ActiveDurationClock,
  cadenceLabel,
  fishingToneFrequency,
  gateVerticalPercent,
  retryDelayMs,
  resolveTranscriptReason,
  SLOW_OPERATION_MS,
  type GamepadActions,
} from "./runtime";
import {
  clearFishingSession,
  loadFishingSession,
  saveFishingSession,
  type ActiveFishingSession,
  type CommittingFishingSession,
} from "./session";
import { CAST_RANGES, cycleChoice, INVITATION_LABELS, type CastRange } from "./uiRules";
import { playFishingTone, useFishingGamepad, usePausableTimeout } from "./useFishingRuntime";

type StartFishingArgs = FunctionArgs<typeof api.fishing.startFishing>;
type StartFishingResult = FunctionReturnType<typeof api.fishing.startFishing>;
type CompleteFishingArgs = FunctionArgs<typeof api.fishing.completeFishing>;
type CompleteFishingResult = FunctionReturnType<typeof api.fishing.completeFishing>;
type AbandonFishingArgs = FunctionArgs<typeof api.fishing.abandonAttempt>;
type RecoverFishingArgs = FunctionArgs<typeof api.fishing.recoverOpenAttempt>;
type RecoverFishingResult = FunctionReturnType<typeof api.fishing.recoverOpenAttempt>;
type SetComfortArgs = FunctionArgs<typeof api.fishing.setComfort>;
type SetComfortResult = FunctionReturnType<typeof api.fishing.setComfort>;
export type FishingCollectionSummary = FunctionReturnType<typeof api.fishing.getCollectionSummary>;
export type FishingContext = FunctionReturnType<typeof api.fishing.getContext>;

export type FishingGateway = {
  startFishing: (args: StartFishingArgs) => Promise<StartFishingResult>;
  completeFishing: (args: CompleteFishingArgs) => Promise<CompleteFishingResult>;
  abandonAttempt: (args: AbandonFishingArgs) => Promise<unknown>;
  recoverOpenAttempt: (args: RecoverFishingArgs) => Promise<RecoverFishingResult>;
  setComfort: (args: SetComfortArgs) => Promise<SetComfortResult>;
};

export type FishingSnapshot = {
  state: string;
  speciesId: string;
  invitation: string;
  harmony: number;
  fray: number;
  requestedDisposition: string;
  commitStatus: string;
  canonicalOutcome: string;
};

export type FishingDockTarget = Omit<FishingEdgeState, "inRange"> & {
  readonly label: string;
  readonly x: number;
  readonly y: number;
};

type FishingOverlayProps = {
  playerKey: string;
  day: number;
  gateway: FishingGateway;
  collection: FishingCollectionSummary | undefined;
  context: FishingContext | undefined;
  dock: FishingDockTarget;
  onSnapshot: (snapshot: FishingSnapshot) => void;
};

type AsyncFailure = {
  operation: "recovery" | "start" | "commit" | "abandon";
  message: string;
  recoverable: boolean;
};
type PresetId = keyof typeof FISHING_ACCESSIBILITY_PRESETS;
type OutcomeChoice = Extract<Disposition, "keep" | "release" | "photograph_release">;

const BETWEEN_PHRASE_MS = 650;
const INTRO_MS = 900;
const INTRO_SKIP_MS = 300;
const LANDING_MS = 700;
const BITE_WINDOW_MS = 4_500;
const ECHO_WINDOW_MS = 6_000;
const PRESET_STORAGE = "mosslight.fishing-preset";
const ONE_BUTTON_STORAGE = "mosslight.fishing-one-button";

function friendlyError(error: unknown) {
  return error instanceof Error ? error.message : "The current went quiet. Please try again.";
}

function displayDisposition(disposition: string) {
  return disposition.replaceAll("_", " ");
}

function metersForState(state: ReturnType<typeof createInitialFishingState>) {
  return "meters" in state ? state.meters : { harmony: 0, fray: 0 };
}

function isPresetId(value: string | null): value is PresetId {
  return value !== null && Object.hasOwn(FISHING_ACCESSIBILITY_PRESETS, value);
}

function initialPreset(): PresetId {
  if (typeof localStorage === "undefined") return "gentle";
  const stored = localStorage.getItem(PRESET_STORAGE);
  return isPresetId(stored) ? stored : "gentle";
}

function isCompletionTerminal(message: string) {
  return /expired|abandon|already closed|not pending|not found|invalid transcript|invalid reservation|content unavailable|corrupt/i.test(
    message,
  );
}

function cloneTranscript(transcript: FishingTranscript) {
  return {
    ...transcript,
    phrases: transcript.phrases.map((entry) => ({
      ...entry,
      tapIntervalsMs: [...entry.tapIntervalsMs],
    })),
  };
}

export function FishingOverlay({
  playerKey,
  day,
  gateway,
  collection,
  context,
  dock,
  onSnapshot,
}: FishingOverlayProps) {
  const [state, dispatch] = useReducer(fishingReducer, undefined, createInitialFishingState);
  const [inRange, setInRange] = useState(
    () =>
      worldEvents.getFishingEdgeState()?.dockId === dock.dockId ||
      gameEvents.getFishingEdgeState()?.inRange === true,
  );
  const [castRange, setCastRange] = useState<CastRange>("mid");
  const [invitation, setInvitation] = useState<InvitationMotion>("drift");
  const [tapTimes, setTapTimes] = useState<readonly number[]>([]);
  const tapTimesRef = useRef<readonly number[]>([]);
  const [callBeatIndex, setCallBeatIndex] = useState(-1);
  const [introSkippable, setIntroSkippable] = useState(false);
  const [transcriptPhrases, setTranscriptPhrases] = useState<readonly PhraseTranscript[]>([]);
  const [ribbonPosition, setRibbonPosition] = useState(50);
  const [paused, setPaused] = useState(false);
  const [hidden, setHidden] = useState(() => document.visibilityState === "hidden");
  const [failure, setFailure] = useState<AsyncFailure | null>(null);
  const [escapeReason, setEscapeReason] = useState<FishingTranscript["reason"]>("harmony");
  const [retryNonce, setRetryNonce] = useState(0);
  const [retryCount, setRetryCount] = useState(0);
  const [retryingInMs, setRetryingInMs] = useState(0);
  const [recoveryPending, setRecoveryPending] = useState(false);
  const [announcement, setAnnouncement] = useState("Walk to the dock to listen for fish.");
  const [presetId, setPresetId] = useState<PresetId>(initialPreset);
  const [oneButton, setOneButton] = useState(
    () => localStorage.getItem(ONE_BUTTON_STORAGE) === "true",
  );
  const [selectedOutcome, setSelectedOutcome] = useState<OutcomeChoice>("release");
  const [recoveredCommit, setRecoveredCommit] = useState<CommittingFishingSession | null>(null);
  const [recoveredResult, setRecoveredResult] = useState<CompleteFishingResult | null>(null);
  const overlayRef = useRef<HTMLElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const activeClockRef = useRef(new ActiveDurationClock());
  const rulesPresetRef = useRef<PresetId | null>(null);
  const phraseSpeedRef = useRef(1);
  const timingPausedRef = useRef(false);
  const hadStoredPresetRef = useRef(isPresetId(localStorage.getItem(PRESET_STORAGE)));
  const retryTimerRef = useRef<number | null>(null);
  const callKeyRef = useRef("");

  const accessibility = useMemo(
    () =>
      resolveFishingAccessibility(presetId, {
        oneButtonControls: oneButton,
        autoEcho: oneButton || presetId === "story",
        autoSteer: oneButton || presetId === "story",
      }),
    [oneButton, presetId],
  );
  const timingPaused = paused || hidden;
  timingPausedRef.current = timingPaused;
  const species = "species" in state ? state.species : undefined;
  const meters = metersForState(state);
  const phrase = useMemo(() => {
    if (!("phraseIndex" in state) || !species || !("seed" in state)) return null;
    return generateEncounterPhrase(species, state.phraseIndex, state.seed);
  }, [species, state]);
  const targetPosition =
    phrase && species && "seed" in state
      ? alignmentTarget(state.seed, species.id, phrase.phraseIndex)
      : 50;
  const speed = accessibility.encounterSpeed;
  const modalActive =
    state.kind !== "IDLE" ||
    recoveredCommit !== null ||
    recoveredResult !== null ||
    failure !== null ||
    recoveryPending;

  const setTaps = useCallback((times: readonly number[]) => {
    tapTimesRef.current = times;
    setTapTimes(times);
  }, []);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
    retryTimerRef.current = null;
    setRetryingInMs(0);
  }, []);

  const clearEncounterLocals = useCallback(() => {
    setTaps([]);
    setCallBeatIndex(-1);
    setTranscriptPhrases([]);
    setFailure(null);
    setPaused(false);
    setRibbonPosition(50);
    setEscapeReason("harmony");
    setRetryCount(0);
    setRecoveredCommit(null);
    setRecoveredResult(null);
    activeClockRef.current.reset();
    rulesPresetRef.current = null;
    phraseSpeedRef.current = 1;
    clearRetryTimer();
    clearFishingSession(localStorage, playerKey);
  }, [clearRetryTimer, playerKey, setTaps]);

  const reset = useCallback(() => {
    dispatch({ type: "ACK_RESULT" });
    clearEncounterLocals();
  }, [clearEncounterLocals]);

  const resumeFishing = useCallback(() => {
    setPaused(false);
    setAnnouncement("Rippleweave resumed exactly where you paused.");
  }, []);
  const letFishGo = useCallback(() => {
    setPaused(false);
    dispatch({ type: "LET_GO" });
  }, []);
  const selectCastRange = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const selected = event.currentTarget.dataset.castRange;
    const range = CAST_RANGES.find((candidate) => candidate === selected);
    if (range) setCastRange(range);
  }, []);
  const selectInvitation = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const selected = event.currentTarget.dataset.invitation;
    const motion = INVITATION_MOTIONS.find((candidate) => candidate === selected);
    if (motion) setInvitation(motion);
  }, []);

  const beginAiming = useCallback(() => {
    if (state.kind !== "IDLE" || !inRange || !context || context.activeAttempt) return;
    dispatch({ type: "BEGIN_AIMING" });
    setAnnouncement("Aim your cast. Choose near, middle, or far water.");
  }, [context, inRange, state.kind]);

  useEffect(() => {
    if (!context || hadStoredPresetRef.current) return;
    const durablePreset = context.profile.assistPreset;
    setPresetId(durablePreset === "standard" ? "natural" : durablePreset);
    hadStoredPresetRef.current = true;
  }, [context]);

  useEffect(() => {
    const session = loadFishingSession(localStorage, playerKey);
    if (!session) return;
    const foundSpecies = getFishSpecies(session.speciesId);
    if (!foundSpecies) {
      clearFishingSession(localStorage, playerKey);
      return;
    }
    if (session.mode === "committing") {
      setRecoveredCommit(session);
      setAnnouncement(`Resuming the saved outcome for ${foundSpecies.displayName}.`);
      return;
    }
    setAnnouncement(`Checking ${foundSpecies.displayName}'s open ripple with Convex.`);
  }, [playerKey]);

  useEffect(() => {
    if (!context || recoveredCommit || recoveredResult || state.kind !== "IDLE") return;
    const active = context.activeAttempt;
    const localSession = loadFishingSession(localStorage, playerKey);
    if (!active) {
      if (localSession?.mode === "active") clearFishingSession(localStorage, playerKey);
      return;
    }
    let current = true;
    setRecoveryPending(true);
    setFailure(null);
    void gateway
      .recoverOpenAttempt({ playerKey })
      .then((recovery) => {
        if (!current || !recovery) {
          if (current) clearFishingSession(localStorage, playerKey);
          return;
        }
        const foundSpecies = getFishSpecies(recovery.speciesId);
        if (!foundSpecies) throw new Error("Recovered fish is missing from this catalog version.");
        dispatch({
          type: "HYDRATE_RECOVERY",
          recovery: {
            attemptId: recovery.attemptId,
            invitation: recovery.invitation,
            species: foundSpecies,
            seed: recovery.seed,
            biteDelayMs: recovery.biteDelayMs,
          },
        });
        // The reducer restarts a recovered encounter at WAITING. Reset the partial local
        // transcript too, otherwise phrase zero would be appended after stale phrases.
        setTranscriptPhrases([]);
        const rulesPreset =
          localSession?.mode === "active" && localSession.attemptId === recovery.attemptId
            ? (localSession.rulesPresetId ??
              (context.profile.assistPreset === "standard"
                ? "natural"
                : context.profile.assistPreset))
            : context.profile.assistPreset === "standard"
              ? "natural"
              : context.profile.assistPreset;
        const restoredDuration =
          localSession?.mode === "active" && localSession.attemptId === recovery.attemptId
            ? localSession.activeDurationMs
            : 0;
        rulesPresetRef.current = rulesPreset;
        const recoveryStartedAt = performance.now();
        activeClockRef.current.start(recoveryStartedAt, restoredDuration);
        if (timingPausedRef.current) activeClockRef.current.pause(recoveryStartedAt);
        setRetryCount(0);
        clearRetryTimer();
        saveFishingSession(localStorage, playerKey, {
          version: 1,
          mode: "active",
          attemptId: recovery.attemptId,
          invitation: recovery.invitation,
          speciesId: recovery.speciesId,
          seed: recovery.seed,
          biteDelayMs: recovery.biteDelayMs,
          activeDurationMs: restoredDuration,
          rulesPresetId: rulesPreset,
          phrases: [],
        });
        setAnnouncement(`Recovered ${foundSpecies.displayName}'s open ripple from Convex.`);
      })
      .catch((error: unknown) => {
        if (!current) return;
        setFailure({ operation: "recovery", message: friendlyError(error), recoverable: false });
      })
      .finally(() => {
        if (current) setRecoveryPending(false);
      });
    return () => {
      current = false;
    };
  }, [
    clearRetryTimer,
    context,
    gateway,
    playerKey,
    recoveredCommit,
    recoveredResult,
    retryNonce,
    state.kind,
  ]);

  useEffect(() => {
    const recent = context?.recentAttempt;
    const completion = recent?.completion;
    if (!recent || !completion || !recoveredCommit) return;
    if (recent.attemptId !== recoveredCommit.attemptId) return;
    setRecoveredResult({
      attemptId: recent.attemptId,
      speciesId: recent.speciesId,
      rarity: recent.rarity,
      ...completion,
      status: "completed",
    });
    setRecoveredCommit(null);
    clearFishingSession(localStorage, playerKey);
  }, [context, playerKey, recoveredCommit]);

  useEffect(() => {
    const onEdge = (edge: FishingEdgeState | null) => setInRange(edge?.dockId === dock.dockId);
    const onRequested = (requested: Omit<FishingEdgeState, "inRange">) => {
      if (requested.dockId === dock.dockId) beginAiming();
    };
    const onLegacyEdge = ({ inRange: nextInRange }: { inRange: boolean }) => {
      if (!worldEvents.getFishingEdgeState()) setInRange(nextInRange);
    };
    const onLegacyRequested = () => {
      if (!worldEvents.getFishingEdgeState()) beginAiming();
    };
    worldEvents.on("fishingEdgeChanged", onEdge);
    worldEvents.on("fishingRequested", onRequested);
    gameEvents.on("fishingEdgeChanged", onLegacyEdge);
    gameEvents.on("fishingRequested", onLegacyRequested);
    onEdge(worldEvents.getFishingEdgeState());
    if (!worldEvents.getFishingEdgeState()) {
      setInRange(gameEvents.getFishingEdgeState()?.inRange ?? false);
    }
    return () => {
      worldEvents.off("fishingEdgeChanged", onEdge);
      worldEvents.off("fishingRequested", onRequested);
      gameEvents.off("fishingEdgeChanged", onLegacyEdge);
      gameEvents.off("fishingRequested", onLegacyRequested);
    };
  }, [beginAiming, dock.dockId]);

  useEffect(() => {
    gameEvents.emit("fishingWorldState", {
      active:
        state.kind !== "IDLE" ||
        recoveredCommit !== null ||
        recoveredResult !== null ||
        failure !== null ||
        recoveryPending,
      castRange: state.kind === "IDLE" ? null : castRange,
      harmony: meters.harmony,
      fray: meters.fray,
    });
  }, [
    castRange,
    failure,
    meters.fray,
    meters.harmony,
    recoveredCommit,
    recoveredResult,
    recoveryPending,
    state.kind,
  ]);

  useEffect(() => {
    const requestedDisposition =
      recoveredCommit?.requestedDisposition ??
      (state.kind === "COMMITTING" ? state.requestedDisposition : "");
    const result = recoveredResult ?? (state.kind === "RESULT" ? state.result : null);
    onSnapshot({
      state: recoveredCommit
        ? "committing"
        : recoveredResult
          ? "result"
          : failure && state.kind === "IDLE"
            ? "recovery_error"
            : state.kind.toLowerCase(),
      speciesId: recoveredCommit?.speciesId ?? result?.speciesId ?? species?.id ?? "",
      invitation: recoveredCommit?.invitation ?? ("invitation" in state ? state.invitation : ""),
      harmony: result?.harmony ?? meters.harmony,
      fray: result?.fray ?? meters.fray,
      requestedDisposition,
      commitStatus:
        failure?.operation === "commit"
          ? "error"
          : recoveredCommit || state.kind === "COMMITTING"
            ? "saving"
            : "idle",
      canonicalOutcome: result?.disposition ?? "",
    });
  }, [
    failure,
    meters.fray,
    meters.harmony,
    onSnapshot,
    recoveredCommit,
    recoveredResult,
    species?.id,
    state,
  ]);

  useEffect(() => {
    if (state.kind !== "REQUESTING_ENCOUNTER") return;
    let current = true;
    setFailure(null);
    setAnnouncement("Your invitation travels across the pond.");
    const slowTimer = window.setTimeout(() => {
      if (current) {
        setFailure({
          operation: "start",
          message: "The current is slow. This cast is still safe to retry or cancel.",
          recoverable: false,
        });
      }
    }, SLOW_OPERATION_MS);
    void gateway
      .setComfort({ playerKey, assistPreset: presetId })
      .then(() =>
        gateway.startFishing({
          playerKey,
          attemptId: state.attemptId,
          day,
          habitatId: dock.habitatId,
          invitation: state.invitation,
        }),
      )
      .then((envelope) => {
        if (!current) return;
        if (envelope.status !== "open") {
          throw new Error("This cast has already closed. Return to the pond and cast again.");
        }
        const foundSpecies = getFishSpecies(envelope.speciesId);
        if (!foundSpecies) throw new Error("This fish's song is not in the current catalog.");
        setFailure(null);
        setRetryCount(0);
        const encounterStartedAt = performance.now();
        activeClockRef.current.start(encounterStartedAt);
        if (timingPausedRef.current) activeClockRef.current.pause(encounterStartedAt);
        const session: ActiveFishingSession = {
          version: 1,
          mode: "active",
          attemptId: envelope.attemptId,
          invitation: state.invitation,
          speciesId: foundSpecies.id,
          seed: envelope.seed,
          biteDelayMs: envelope.biteDelayMs,
          activeDurationMs: 0,
          rulesPresetId: rulesPresetRef.current ?? presetId,
          phrases: [],
        };
        saveFishingSession(localStorage, playerKey, session);
        dispatch({
          type: "ENCOUNTER_READY",
          attemptId: envelope.attemptId,
          species: foundSpecies,
          seed: envelope.seed,
          biteDelayMs: envelope.biteDelayMs,
        });
      })
      .catch((error: unknown) => {
        if (!current) return;
        setFailure({ operation: "start", message: friendlyError(error), recoverable: false });
      })
      .finally(() => window.clearTimeout(slowTimer));
    return () => {
      current = false;
      window.clearTimeout(slowTimer);
    };
  }, [day, dock.habitatId, gateway, playerKey, presetId, retryNonce, state]);

  usePausableTimeout(
    () => {
      dispatch({ type: "BITE_DUE" });
      const biteSpecies = state.kind === "WAITING" ? state.species : undefined;
      playFishingTone(fishingToneFrequency(biteSpecies?.soundTokens[0] ?? "water.bite"), 180);
      setAnnouncement("Bite! Press Space, E, or tap Hook now.");
    },
    state.kind === "WAITING" ? state.biteDelayMs / speed : 1,
    state.kind === "WAITING",
    timingPaused,
    state.kind === "WAITING" ? `wait:${state.attemptId}` : "wait:off",
  );

  usePausableTimeout(
    () => {
      dispatch({ type: "MISSED_BITE" });
      setAnnouncement("The fish slipped away, leaving a clue in your journal.");
    },
    BITE_WINDOW_MS / speed,
    state.kind === "BITE_ALERT",
    timingPaused,
    state.kind === "BITE_ALERT" ? `bite:${state.attemptId}` : "bite:off",
  );

  usePausableTimeout(
    () => dispatch({ type: "INTRO_COMPLETE" }),
    INTRO_MS / speed,
    state.kind === "CHORUS_INTRO",
    timingPaused,
    state.kind === "CHORUS_INTRO" ? `intro:${state.attemptId}` : "intro:off",
  );

  usePausableTimeout(
    () => setIntroSkippable(true),
    INTRO_SKIP_MS / speed,
    state.kind === "CHORUS_INTRO",
    timingPaused,
    state.kind === "CHORUS_INTRO" ? `intro-skip:${state.attemptId}` : "intro-skip:off",
  );

  useEffect(() => {
    if (state.kind !== "CHORUS_INTRO") return;
    setIntroSkippable(false);
    setAnnouncement(
      `${state.species.displayName} answers. Listen for the spaces between its ripples.`,
    );
  }, [state]);

  const phraseCallKey =
    state.kind === "FISH_CALL" && phrase ? `${state.attemptId}:${phrase.phraseIndex}` : "";
  useEffect(() => {
    if (!phraseCallKey || phraseCallKey === callKeyRef.current) return;
    callKeyRef.current = phraseCallKey;
    phraseSpeedRef.current = speed;
    setTaps([]);
    setCallBeatIndex(0);
    playFishingTone(
      fishingToneFrequency(
        `${phrase?.cue.audioToken ?? "water.call"}:${species?.soundTokens[0] ?? "fish"}`,
      ),
      110,
    );
    setAnnouncement(
      `${phrase?.cue.caption ?? "Ripple call"}. Listen: ${(phrase?.beatIntervalsMs.length ?? 0) + 1} beats.`,
    );
  }, [phrase, phraseCallKey, setTaps, species, speed]);

  const advanceCallBeat = useCallback(() => {
    if (state.kind !== "FISH_CALL" || !phrase) return;
    if (callBeatIndex < phrase.beatIntervalsMs.length) {
      const nextIndex = callBeatIndex + 1;
      setCallBeatIndex(nextIndex);
      playFishingTone(
        fishingToneFrequency(
          `${phrase.cue.audioToken}:${state.species.soundTokens[nextIndex % state.species.soundTokens.length]}`,
          nextIndex,
        ),
        110,
      );
      const priorInterval = phrase.beatIntervalsMs[nextIndex - 1];
      if (priorInterval !== undefined) {
        setAnnouncement(
          `Beat ${nextIndex + 1} of ${phrase.beatIntervalsMs.length + 1}: ${cadenceLabel(priorInterval)} space.`,
        );
      }
      return;
    }
    setCallBeatIndex(-1);
    dispatch({ type: "CALL_COMPLETE" });
    setAnnouncement("Your turn. The first tap starts your clock; echo the same spaces.");
  }, [callBeatIndex, phrase, state]);

  const nextCallDelay =
    phrase && callBeatIndex >= 0 && callBeatIndex < phrase.beatIntervalsMs.length
      ? (phrase.beatIntervalsMs[callBeatIndex] ?? 350) / phraseSpeedRef.current
      : 350 / phraseSpeedRef.current;
  usePausableTimeout(
    advanceCallBeat,
    nextCallDelay,
    state.kind === "FISH_CALL" && callBeatIndex >= 0,
    timingPaused,
    state.kind === "FISH_CALL" && phrase
      ? `call:${state.attemptId}:${phrase.phraseIndex}:${callBeatIndex}`
      : "call:off",
  );

  usePausableTimeout(
    () => dispatch({ type: "ADVANCE_AFTER_PHRASE" }),
    BETWEEN_PHRASE_MS / speed,
    state.kind === "PHRASE_RESULT",
    timingPaused,
    state.kind === "PHRASE_RESULT"
      ? `result:${state.attemptId}:${state.phraseIndex}`
      : "result:off",
  );

  useEffect(() => {
    if (state.kind !== "PHRASE_RESULT") return;
    setAnnouncement(
      state.rank === "miss"
        ? "The rhythm frayed, but the fish is still listening."
        : `${state.rank} reply. Harmony is ${state.meters.harmony} percent.`,
    );
  }, [state]);

  usePausableTimeout(
    () => dispatch({ type: "LANDING_COMPLETE" }),
    LANDING_MS / speed,
    state.kind === "LANDING",
    timingPaused,
    state.kind === "LANDING" ? `landing:${state.attemptId}` : "landing:off",
  );

  useEffect(() => {
    if (state.kind !== "LANDING") return;
    setAnnouncement(`${state.species.displayName} rises through the mosslight.`);
  }, [state]);

  usePausableTimeout(
    () => dispatch({ type: "COMMIT_ESCAPE" }),
    LANDING_MS / speed,
    state.kind === "ESCAPED",
    timingPaused,
    state.kind === "ESCAPED" ? `escaped:${state.attemptId}` : "escaped:off",
  );

  useEffect(() => {
    if (state.kind !== "ESCAPED") return;
    setEscapeReason(state.reason);
  }, [state]);

  useEffect(() => {
    if (state.kind !== "COMMITTING") return;
    const outcome = state.requestedDisposition === "escaped" ? "escaped" : "landed";
    const transcript: FishingTranscript = {
      durationMs: Math.max(1_000, activeClockRef.current.elapsed(performance.now())),
      outcome,
      reason: resolveTranscriptReason({
        outcome,
        harmony: state.meters.harmony,
        escapeReason,
      }),
      phrases: transcriptPhrases,
    };
    const record: CommittingFishingSession = {
      version: 1,
      mode: "committing",
      attemptId: state.attemptId,
      invitation: state.invitation,
      speciesId: state.species.id,
      requestedDisposition: state.requestedDisposition,
      transcript,
    };
    saveFishingSession(localStorage, playerKey, record);
  }, [escapeReason, playerKey, state, transcriptPhrases]);

  const commitRecord = useMemo<CommittingFishingSession | null>(() => {
    if (recoveredCommit) return recoveredCommit;
    if (state.kind !== "COMMITTING") return null;
    const outcome = state.requestedDisposition === "escaped" ? "escaped" : "landed";
    return {
      version: 1,
      mode: "committing",
      attemptId: state.attemptId,
      invitation: state.invitation,
      speciesId: state.species.id,
      requestedDisposition: state.requestedDisposition,
      transcript: {
        durationMs: Math.max(1_000, activeClockRef.current.elapsed(performance.now())),
        outcome,
        reason: resolveTranscriptReason({
          outcome,
          harmony: state.meters.harmony,
          escapeReason,
        }),
        phrases: transcriptPhrases,
      },
    };
  }, [escapeReason, recoveredCommit, state, transcriptPhrases]);

  useEffect(() => {
    if (!commitRecord) return;
    let current = true;
    setFailure(null);
    const slowTimer = window.setTimeout(() => {
      if (current) {
        setFailure({
          operation: "commit",
          message: "Saving is taking longer than eight seconds. Your outcome is still safe.",
          recoverable: false,
        });
      }
    }, SLOW_OPERATION_MS);
    void gateway
      .completeFishing({
        playerKey,
        attemptId: commitRecord.attemptId,
        transcript: cloneTranscript(commitRecord.transcript),
        requestedDisposition: commitRecord.requestedDisposition,
      })
      .then((result) => {
        if (!current) return;
        setFailure(null);
        setRetryCount(0);
        clearFishingSession(localStorage, playerKey);
        if (recoveredCommit) {
          setRecoveredCommit(null);
          setRecoveredResult(result);
        } else {
          dispatch({ type: "COMMIT_SUCCEEDED", result });
        }
        const foundSpecies = getFishSpecies(result.speciesId);
        setAnnouncement(
          result.caught
            ? `${foundSpecies?.displayName ?? "The fish"} was ${displayDisposition(result.disposition)}. Progress saved.`
            : "The fish slipped free. A new clue was saved.",
        );
      })
      .catch((error: unknown) => {
        if (!current) return;
        const message = friendlyError(error);
        setFailure({
          operation: "commit",
          message,
          recoverable: isCompletionTerminal(message),
        });
      })
      .finally(() => window.clearTimeout(slowTimer));
    return () => {
      current = false;
      window.clearTimeout(slowTimer);
    };
  }, [commitRecord, gateway, playerKey, recoveredCommit, retryNonce]);

  useEffect(() => {
    const pauseForFocusLoss = () => {
      if (state.kind !== "IDLE" && state.kind !== "RESULT" && state.kind !== "COMMITTING") {
        setPaused(true);
        setAnnouncement("Rippleweave paused while the window is away; your taps are preserved.");
      }
    };
    const onVisibility = () => {
      const isHidden = document.visibilityState === "hidden";
      setHidden(isHidden);
      if (isHidden) pauseForFocusLoss();
    };
    window.addEventListener("blur", pauseForFocusLoss);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", pauseForFocusLoss);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [state.kind]);

  useEffect(() => {
    if (timingPaused) activeClockRef.current.pause(performance.now());
    else activeClockRef.current.resume(performance.now());
  }, [timingPaused]);

  useEffect(() => {
    if (!species || !("attemptId" in state) || state.kind === "COMMITTING") {
      return;
    }
    const session = loadFishingSession(localStorage, playerKey);
    if (!session || session.mode !== "active" || session.attemptId !== state.attemptId) return;
    saveFishingSession(localStorage, playerKey, {
      ...session,
      activeDurationMs: activeClockRef.current.elapsed(performance.now()),
      phrases: transcriptPhrases,
    });
  }, [playerKey, species, state, transcriptPhrases, timingPaused]);

  useEffect(() => {
    if (state.kind !== "OUTCOME_CHOICE") return;
    setSelectedOutcome(state.species.rarity === "wonder" ? "photograph_release" : "release");
  }, [state]);

  useEffect(() => {
    if (!modalActive) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => previousFocusRef.current?.focus();
  }, [modalActive]);

  useEffect(() => {
    if (!modalActive) return;
    const focusTimer = window.setTimeout(() => {
      overlayRef.current?.querySelector<HTMLElement>("[data-autofocus='true']")?.focus();
    });
    return () => window.clearTimeout(focusTimer);
  }, [modalActive, recoveredCommit, recoveredResult, state.kind]);

  useEffect(() => {
    if (state.kind !== "AIMING" && state.kind !== "INVITATION" && state.kind !== "OUTCOME_CHOICE") {
      return;
    }
    const focusTimer = window.setTimeout(() => {
      overlayRef.current
        ?.querySelector<HTMLElement>("[role='radio'][aria-checked='true']")
        ?.focus();
    });
    return () => window.clearTimeout(focusTimer);
  }, [castRange, invitation, selectedOutcome, state.kind]);

  const confirmAim = useCallback(() => {
    if (state.kind !== "AIMING") return;
    const rangeOffset = castRange === "near" ? 46 : castRange === "far" ? 170 : 108;
    dispatch({
      type: "LOCK_CAST",
      target: { habitatId: dock.habitatId, x: dock.x + rangeOffset, y: dock.y + 100 },
    });
    setAnnouncement("Choose how the lure will introduce itself.");
  }, [castRange, dock.habitatId, dock.x, dock.y, state.kind]);

  const requestEncounter = useCallback(() => {
    if (state.kind !== "INVITATION") return;
    const attemptId = crypto.randomUUID();
    rulesPresetRef.current = presetId;
    setTranscriptPhrases([]);
    dispatch({ type: "REQUEST_ENCOUNTER", attemptId, invitation });
  }, [invitation, presetId, state.kind]);

  const hookBite = useCallback(() => {
    if (state.kind !== "BITE_ALERT") return;
    playFishingTone(fishingToneFrequency(state.species.soundTokens[1], 1), 150);
    dispatch({ type: "HOOK_BITE" });
  }, [state]);

  const submitCurrentPhrase = useCallback(
    (rawIntervals: readonly number[]) => {
      if (state.kind !== "PLAYER_ECHO" || !phrase) return;
      const authoredIntervals = rawIntervals.map((interval) => interval * phraseSpeedRef.current);
      const rulesPreset = rulesPresetRef.current ?? presetId;
      const rulesAccessibility = resolveFishingAccessibility(rulesPreset);
      const tapIntervalsMs = phrase.beatIntervalsMs.map((_, index) => {
        const interval = authoredIntervals[index] ?? 5_000;
        return Math.max(80, Math.min(5_000, Math.round(interval)));
      });
      const alignmentPermille = Math.max(
        0,
        Math.min(1_000, Math.round(1_000 - Math.abs(ribbonPosition - targetPosition) * 15)),
      );
      const score = scoreRelativeIntervals({
        difficulty: state.species.difficulty,
        callIntervalsMs: phrase.beatIntervalsMs,
        playerIntervalsMs: tapIntervalsMs,
        toleranceMultiplier: rulesAccessibility.toleranceMultiplier,
      });
      const entry = { phraseIndex: state.phraseIndex, tapIntervalsMs, alignmentPermille };
      setTranscriptPhrases((current) => [...current, entry]);
      dispatch({
        type: "SUBMIT_PHRASE",
        score,
        alignmentPermille,
        frayGainMultiplier: rulesAccessibility.frayGainMultiplier,
        frayRecoveryMultiplier: rulesAccessibility.frayRecoveryMultiplier,
        storyMode: rulesPreset === "story",
      });
      setTaps([]);
    },
    [phrase, presetId, ribbonPosition, setTaps, state, targetPosition],
  );

  usePausableTimeout(
    () => {
      submitCurrentPhrase(intervalsFromTimestamps(tapTimesRef.current));
      setAnnouncement("The reply window closed. The fish may offer another phrase.");
    },
    ECHO_WINDOW_MS / speed,
    state.kind === "PLAYER_ECHO" && tapTimes.length > 0,
    timingPaused,
    state.kind === "PLAYER_ECHO" && phrase
      ? `echo:${state.attemptId}:${phrase.phraseIndex}`
      : "echo:off",
  );

  const echoBeat = useCallback(() => {
    if (timingPaused || state.kind !== "PLAYER_ECHO" || !phrase) return;
    const now = activeClockRef.current.elapsed(performance.now());
    const currentTimes = tapTimesRef.current;
    const previousTap = currentTimes[currentTimes.length - 1];
    if (previousTap !== undefined && now - previousTap < 80 / phraseSpeedRef.current) {
      setAnnouncement("Give each ripple a little breathing room.");
      return;
    }
    playFishingTone(
      fishingToneFrequency(
        state.species.soundTokens[currentTimes.length % state.species.soundTokens.length],
        currentTimes.length,
      ),
      90,
    );
    const nextTimes = [...currentTimes, now];
    setTaps(nextTimes);
    if (nextTimes.length < phrase.beatIntervalsMs.length + 1) {
      setAnnouncement(
        nextTimes.length === 1
          ? "Clock started. Now echo the spaces."
          : `Echo beat ${nextTimes.length}. Keep the fish's spacing.`,
      );
      return;
    }
    submitCurrentPhrase(intervalsFromTimestamps(nextTimes));
  }, [phrase, setTaps, state, submitCurrentPhrase, timingPaused]);

  useEffect(() => {
    if (state.kind !== "PLAYER_ECHO" || !phrase || timingPaused) return;
    if (accessibility.autoSteer) setRibbonPosition(targetPosition);
    else if (accessibility.steeringAssist === "strong") setRibbonPosition(targetPosition);
    else if (accessibility.steeringAssist === "light") {
      setRibbonPosition((current) => current + (targetPosition - current) * 0.5);
    }
  }, [
    accessibility.autoSteer,
    accessibility.steeringAssist,
    phrase,
    state.kind,
    targetPosition,
    timingPaused,
  ]);

  const autoEchoIndex = tapTimes.length;
  const autoEchoDelay =
    autoEchoIndex === 0
      ? 450 / phraseSpeedRef.current
      : (phrase?.beatIntervalsMs[autoEchoIndex - 1] ?? 450) / phraseSpeedRef.current;
  usePausableTimeout(
    echoBeat,
    autoEchoDelay,
    state.kind === "PLAYER_ECHO" && accessibility.autoEcho,
    timingPaused,
    state.kind === "PLAYER_ECHO" && phrase
      ? `auto:${state.attemptId}:${phrase.phraseIndex}:${autoEchoIndex}`
      : "auto:off",
  );

  const chooseOutcome = useCallback(
    (disposition: OutcomeChoice) => {
      if (state.kind !== "OUTCOME_CHOICE") return;
      dispatch({ type: "CHOOSE_OUTCOME", disposition });
    },
    [state.kind],
  );

  const confirmSelectedOutcome = useCallback(() => {
    chooseOutcome(selectedOutcome);
  }, [chooseOutcome, selectedOutcome]);

  const selectOutcomeFromButton = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const disposition = event.currentTarget.dataset.disposition;
    if (
      disposition === "keep" ||
      disposition === "release" ||
      disposition === "photograph_release"
    ) {
      setSelectedOutcome(disposition);
    }
  }, []);

  const steerWithPointer = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (state.kind !== "PLAYER_ECHO") return;
      if (event.pointerType === "touch") event.currentTarget.setPointerCapture(event.pointerId);
      const bounds = event.currentTarget.getBoundingClientRect();
      setRibbonPosition(
        Math.max(0, Math.min(100, ((event.clientX - bounds.left) / bounds.width) * 100)),
      );
    },
    [state.kind],
  );

  const steerWhileDragging = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (event.buttons !== 0 || event.pointerType === "touch") steerWithPointer(event);
    },
    [steerWithPointer],
  );

  const abandonWithRetry = useCallback(
    async (attemptId: string) => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          // Retries are sequential so one idempotent attempt is in flight at a time.
          // oxlint-disable-next-line no-await-in-loop
          await gateway.abandonAttempt({ playerKey, attemptId });
          dispatch({ type: "ABANDON_SUCCEEDED", attemptId });
          clearEncounterLocals();
          return;
        } catch (error: unknown) {
          if (attempt === 4) {
            setFailure({
              operation: "abandon",
              message: friendlyError(error),
              recoverable: false,
            });
            return;
          }
          // oxlint-disable-next-line no-await-in-loop
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, retryDelayMs(attempt));
          });
        }
      }
    },
    [clearEncounterLocals, gateway, playerKey],
  );

  const cancelPending = useCallback(() => {
    if (state.kind === "AIMING" || state.kind === "INVITATION") {
      dispatch({ type: "CANCEL" });
      return;
    }
    if (state.kind === "REQUESTING_ENCOUNTER" || state.kind === "WAITING") {
      void abandonWithRetry(state.attemptId);
    }
  }, [abandonWithRetry, state]);

  const letBitePass = useCallback(() => {
    if (state.kind !== "BITE_ALERT") return;
    dispatch({ type: "MISSED_BITE" });
    setAnnouncement("You let the ripple pass. The fish leaves a useful clue.");
  }, [state.kind]);

  const replayCall = useCallback(() => {
    if (!accessibility.callReplay || state.kind !== "PLAYER_ECHO" || !phrase) return;
    dispatch({ type: "REPLAY_CALL" });
    setTaps([]);
    callKeyRef.current = "";
    setAnnouncement("The fish repeats its call without penalty.");
  }, [accessibility.callReplay, phrase, setTaps, state.kind]);

  const scheduleRetry = useCallback(() => {
    clearRetryTimer();
    const delay = retryDelayMs(retryCount);
    setRetryingInMs(delay);
    setRetryCount((value) => value + 1);
    retryTimerRef.current = window.setTimeout(() => {
      setRetryingInMs(0);
      setRetryNonce((value) => value + 1);
    }, delay);
  }, [clearRetryTimer, retryCount]);

  const retryFailure = useCallback(() => {
    if (failure?.operation === "abandon") {
      setFailure(null);
      cancelPending();
      return;
    }
    scheduleRetry();
  }, [cancelPending, failure?.operation, scheduleRetry]);

  const recoverFromTerminalFailure = useCallback(() => {
    clearEncounterLocals();
    if (state.kind === "COMMITTING") {
      dispatch({ type: "RECOVERY_ABORTED" });
    }
  }, [clearEncounterLocals, state.kind]);

  const cycleForState = useCallback(
    (direction: -1 | 1) => {
      if (state.kind === "AIMING") {
        setCastRange((current) => cycleChoice(CAST_RANGES, current, direction));
      } else if (state.kind === "INVITATION") {
        setInvitation((current) => cycleChoice(INVITATION_MOTIONS, current, direction));
      } else if (state.kind === "PLAYER_ECHO") {
        setRibbonPosition((current) => Math.max(0, Math.min(100, current + direction * 9)));
      } else if (state.kind === "OUTCOME_CHOICE") {
        const choices: readonly OutcomeChoice[] =
          state.species.rarity === "wonder" ? ["photograph_release"] : ["keep", "release"];
        setSelectedOutcome((current) => cycleChoice(choices, current, direction));
      }
    },
    [state],
  );

  const confirmForState = useCallback(() => {
    if (paused) return;
    if (state.kind === "AIMING") confirmAim();
    else if (state.kind === "INVITATION") requestEncounter();
    else if (state.kind === "BITE_ALERT") hookBite();
    else if (state.kind === "CHORUS_INTRO") {
      if (introSkippable) dispatch({ type: "INTRO_COMPLETE" });
      else setAnnouncement("Listen for a moment before skipping the introduction.");
    } else if (state.kind === "PLAYER_ECHO") echoBeat();
    else if (state.kind === "OUTCOME_CHOICE") chooseOutcome(selectedOutcome);
    else if (state.kind === "RESULT") reset();
    else if (recoveredResult) {
      setRecoveredResult(null);
      clearEncounterLocals();
    }
  }, [
    chooseOutcome,
    clearEncounterLocals,
    confirmAim,
    echoBeat,
    hookBite,
    introSkippable,
    paused,
    recoveredResult,
    requestEncounter,
    reset,
    selectedOutcome,
    state.kind,
  ]);

  const cancelForState = useCallback(() => {
    if (paused) {
      resumeFishing();
      return;
    }
    if (
      state.kind === "AIMING" ||
      state.kind === "INVITATION" ||
      state.kind === "REQUESTING_ENCOUNTER" ||
      state.kind === "WAITING"
    ) {
      cancelPending();
    } else if (state.kind === "BITE_ALERT") {
      letBitePass();
    } else if (state.kind === "OUTCOME_CHOICE") {
      chooseOutcome(state.species.rarity === "wonder" ? "photograph_release" : "release");
    } else if (state.kind !== "IDLE" && state.kind !== "COMMITTING" && state.kind !== "RESULT") {
      setPaused(true);
    }
  }, [cancelPending, chooseOutcome, letBitePass, paused, resumeFishing, state]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab" && overlayRef.current) {
        const focusable = [
          ...overlayRef.current.querySelectorAll<HTMLElement>(
            "button:not(:disabled), select, input",
          ),
        ];
        if (focusable.length > 0) {
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }
        return;
      }
      if (event.repeat && (event.code === "Space" || event.code === "KeyE")) return;
      if (state.kind === "IDLE" && !recoveredResult) return;
      if (event.code === "Escape") {
        event.preventDefault();
        cancelForState();
        return;
      }
      if (paused) return;
      const left = event.code === "KeyA" || event.code === "ArrowLeft";
      const right = event.code === "KeyD" || event.code === "ArrowRight";
      if (left || right || event.code === "KeyW" || event.code === "KeyS") {
        event.preventDefault();
        cycleForState(left || event.code === "KeyW" ? -1 : 1);
      }
      if (event.code === "KeyR") {
        event.preventDefault();
        replayCall();
      }
      if (event.code === "Space" || event.code === "KeyE") {
        event.preventDefault();
        confirmForState();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    cancelForState,
    confirmForState,
    cycleForState,
    paused,
    recoveredResult,
    replayCall,
    state.kind,
  ]);

  const onGamepadActions = useCallback(
    (actions: GamepadActions) => {
      if (actions.toggleAssist) setOneButton((value) => !value);
      if (actions.pause || actions.cancel) cancelForState();
      if (actions.replay) replayCall();
      if (actions.steer !== 0) cycleForState(actions.steer);
      if (actions.confirm) confirmForState();
    },
    [cancelForState, confirmForState, cycleForState, replayCall],
  );
  useFishingGamepad(
    (state.kind !== "IDLE" && state.kind !== "COMMITTING") || Boolean(recoveredResult),
    onGamepadActions,
  );

  useEffect(() => {
    localStorage.setItem(PRESET_STORAGE, presetId);
  }, [presetId]);
  useEffect(() => {
    localStorage.setItem(ONE_BUTTON_STORAGE, String(oneButton));
  }, [oneButton]);

  useEffect(() => () => clearRetryTimer(), [clearRetryTimer]);

  const onPresetChange = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      const nextPreset = event.currentTarget.value;
      if (!isPresetId(nextPreset)) return;
      setAnnouncement("Saving your comfort current before it changes the rhythm.");
      void gateway
        .setComfort({ playerKey, assistPreset: nextPreset })
        .then(() => {
          setPresetId(nextPreset);
          setAnnouncement(`${FISHING_ACCESSIBILITY_PRESETS[nextPreset].displayName} is ready.`);
        })
        .catch((error: unknown) => {
          setAnnouncement(`Comfort setting was not changed: ${friendlyError(error)}`);
        });
    },
    [gateway, playerKey],
  );
  const onOneButtonChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    setOneButton(event.currentTarget.checked);
  }, []);

  const collectionLabel = collection
    ? `${collection.discoveredSpecies} / ${collection.catalogSpecies} species · ${collection.totalCaught} landed · ${collection.totalReleased} released`
    : "Collection waking…";
  const ribbonStyle = useMemo<CSSProperties>(
    () => ({
      left: `${ribbonPosition}%`,
      bottom: `${phrase ? gateVerticalPercent(phrase.gatePath) : 24}%`,
    }),
    [phrase, ribbonPosition],
  );
  const gateStyle = useMemo<CSSProperties>(
    () => ({
      left: `${targetPosition}%`,
      bottom: `${phrase ? gateVerticalPercent(phrase.gatePath) : 24}%`,
    }),
    [phrase, targetPosition],
  );
  const harmonyStyle = useMemo<CSSProperties>(
    () => ({ width: `${meters.harmony}%` }),
    [meters.harmony],
  );
  const frayStyle = useMemo<CSSProperties>(() => ({ width: `${meters.fray}%` }), [meters.fray]);

  if (
    state.kind === "IDLE" &&
    !recoveredCommit &&
    !recoveredResult &&
    !failure &&
    (context === undefined || context.activeAttempt !== null || recoveryPending)
  ) {
    return inRange ? (
      <div className="fishing-launch" role="status">
        <strong>Checking the pond…</strong> · Restoring any open ripple
      </div>
    ) : null;
  }

  if (state.kind === "IDLE" && !recoveredCommit && !recoveredResult && !failure) {
    return inRange ? (
      <button className="fishing-launch" type="button" onClick={beginAiming}>
        <strong>Listen to the pond</strong> · Press E
      </button>
    ) : null;
  }

  const renderStage = () => {
    if (paused) {
      return (
        <div className="fishing-stage" role="document" aria-label="Fishing paused">
          <p className="fishing-kicker">Current held safely</p>
          <h2 className="fishing-title" tabIndex={-1} data-autofocus="true">
            Rippleweave paused
          </h2>
          <p>No timer advances while you are away. Your echo taps are preserved.</p>
          <button className="fishing-primary" type="button" onClick={resumeFishing}>
            Resume
          </button>
          {(state.kind === "CHORUS_INTRO" ||
            state.kind === "FISH_CALL" ||
            state.kind === "PLAYER_ECHO") && (
            <button className="fishing-secondary" type="button" onClick={letFishGo}>
              Let the fish go
            </button>
          )}
        </div>
      );
    }
    if (state.kind === "AIMING") {
      return (
        <div className="fishing-stage">
          <p>Choose how far the golden line should settle. Every band holds a welcoming pool.</p>
          <div className="fishing-options" role="radiogroup" aria-label="Cast range">
            {CAST_RANGES.map((range) => (
              <button
                className={`fishing-card ${castRange === range ? "selected" : ""}`}
                type="button"
                role="radio"
                aria-checked={castRange === range}
                key={range}
                data-cast-range={range}
                onClick={selectCastRange}
              >
                <strong>
                  {range[0]?.toUpperCase()}
                  {range.slice(1)}
                </strong>
                <span>
                  {range === "near"
                    ? "Quiet reeds"
                    : range === "mid"
                      ? "Open ripples"
                      : "Deep mosslight"}
                </span>
              </button>
            ))}
          </div>
          <button
            className="fishing-primary"
            type="button"
            data-autofocus="true"
            onClick={confirmAim}
          >
            Cast · Space
          </button>
        </div>
      );
    }
    if (state.kind === "INVITATION") {
      return (
        <div className="fishing-stage">
          <p>How should the lure greet the water? Every motion can answer.</p>
          <div className="fishing-options four" role="radiogroup" aria-label="Invitation motion">
            {INVITATION_MOTIONS.map((motion) => (
              <button
                className={`fishing-card ${invitation === motion ? "selected" : ""}`}
                type="button"
                role="radio"
                aria-checked={invitation === motion}
                key={motion}
                data-invitation={motion}
                onClick={selectInvitation}
              >
                <strong>{INVITATION_LABELS[motion].label}</strong>
                <span>{INVITATION_LABELS[motion].description}</span>
              </button>
            ))}
          </div>
          <button
            className="fishing-primary"
            type="button"
            data-autofocus="true"
            onClick={requestEncounter}
          >
            Invite · Space
          </button>
        </div>
      );
    }
    if (failure) {
      return (
        <div className="fishing-stage" role="alert">
          <p className="fishing-kicker">Current interrupted</p>
          <h2 className="fishing-title" tabIndex={-1} data-autofocus="true">
            The pond is still here.
          </h2>
          <p>{failure.message}</p>
          {failure.recoverable ? (
            <button className="fishing-primary" type="button" onClick={recoverFromTerminalFailure}>
              Return safely
            </button>
          ) : (
            <button
              className="fishing-primary"
              type="button"
              onClick={retryFailure}
              disabled={retryingInMs > 0}
            >
              {retryingInMs > 0
                ? `Retrying in ${Math.ceil(retryingInMs / 1_000)}s…`
                : "Retry safely"}
            </button>
          )}
          {failure.operation === "start" && (
            <button className="fishing-secondary" type="button" onClick={cancelPending}>
              Cancel cast
            </button>
          )}
        </div>
      );
    }
    if (recoveredCommit || state.kind === "REQUESTING_ENCOUNTER" || state.kind === "COMMITTING") {
      return (
        <div className="fishing-stage" role="status">
          <div className="fishing-water" />
          <h2 className="fishing-title" tabIndex={-1} data-autofocus="true">
            {state.kind === "REQUESTING_ENCOUNTER"
              ? "Sending your invitation…"
              : "Saving the story…"}
          </h2>
          <p>Convex keeps this attempt safe and idempotent.</p>
        </div>
      );
    }
    if (state.kind === "WAITING") {
      return (
        <div className="fishing-stage">
          <div className="fishing-water" />
          <h2 className="fishing-title" tabIndex={-1} data-autofocus="true">
            Watch the water…
          </h2>
          <p>Shadows gather around your {state.invitation} invitation.</p>
          <button className="fishing-secondary" type="button" onClick={cancelPending}>
            Cancel cast · Esc
          </button>
        </div>
      );
    }
    if (state.kind === "BITE_ALERT") {
      return (
        <div className="fishing-stage">
          <button
            className="fishing-water bite"
            type="button"
            aria-label="Hook the biting fish"
            onClick={hookBite}
          />
          <h2 className="fishing-title">A ripple answers!</h2>
          <button
            className="fishing-primary"
            type="button"
            data-autofocus="true"
            onClick={hookBite}
          >
            Hook · Space
          </button>
          <button className="fishing-secondary" type="button" onClick={letBitePass}>
            Let it pass · Esc
          </button>
        </div>
      );
    }
    if (state.kind === "OUTCOME_CHOICE") {
      const wonder = state.species.rarity === "wonder";
      const options: readonly OutcomeChoice[] = wonder
        ? ["photograph_release"]
        : ["keep", "release"];
      return (
        <div className="fishing-stage">
          <p className="fishing-kicker">
            {state.species.rarity} · {state.species.behaviorId}
          </p>
          <h2 className="fishing-title" tabIndex={-1} data-autofocus="true">
            {state.species.displayName}
          </h2>
          <p>{state.species.description}</p>
          <div className="fishing-options" role="radiogroup" aria-label="Catch disposition">
            {options.map((option) => (
              <button
                className={`fishing-card ${selectedOutcome === option ? "selected" : ""}`}
                type="button"
                role="radio"
                aria-checked={selectedOutcome === option}
                data-disposition={option}
                key={option}
                onClick={selectOutcomeFromButton}
              >
                <strong>
                  {option === "keep"
                    ? "Keep"
                    : option === "release"
                      ? "Release"
                      : "Photograph & release"}
                </strong>
                <span>
                  {option === "keep"
                    ? "Add this specimen to your satchel."
                    : option === "release"
                      ? "Earn habitat favor."
                      : "Wonder fish always return home."}
                </span>
              </button>
            ))}
          </div>
          <button className="fishing-primary" type="button" onClick={confirmSelectedOutcome}>
            Confirm {displayDisposition(selectedOutcome)} · Space
          </button>
        </div>
      );
    }
    const result = recoveredResult ?? (state.kind === "RESULT" ? state.result : null);
    if (result) {
      const resultSpecies = getFishSpecies(result.speciesId);
      return (
        <div className="fishing-stage">
          <p className="fishing-kicker">Saved to your field journal</p>
          <h2 className="fishing-title" tabIndex={-1} data-autofocus="true">
            {resultSpecies?.displayName ?? "Ripple recorded"}
          </h2>
          <p>
            {result.caught
              ? `${result.lengthCm} cm · ${result.qualityBand} · ${displayDisposition(result.disposition)}`
              : "It slipped away gently, and left a new clue behind."}
          </p>
          <button className="fishing-primary" type="button" onClick={confirmForState}>
            Return to the terrace · Space
          </button>
        </div>
      );
    }
    const activePhrase = state.kind === "FISH_CALL" || state.kind === "PLAYER_ECHO";
    const lastInterval =
      phrase && callBeatIndex > 0 ? phrase.beatIntervalsMs[callBeatIndex - 1] : undefined;
    return (
      <div className="fishing-stage">
        <div
          className={`fishing-water ${state.kind === "PLAYER_ECHO" ? "interactive" : ""}`}
          data-gate-path={phrase?.gatePath}
          onPointerDown={steerWithPointer}
          onPointerMove={steerWhileDragging}
        >
          {activePhrase && (
            <span className="ribbon-marker" aria-label="Golden line ribbon" style={ribbonStyle} />
          )}
          {activePhrase && (
            <span className="gate-marker" aria-label="Teal alignment gate" style={gateStyle} />
          )}
        </div>
        {phrase && activePhrase && (
          <>
            <div
              className="beat-row"
              aria-label={`${phrase.beatIntervalsMs.length + 1} ripple beats`}
            >
              {Array.from({ length: phrase.beatIntervalsMs.length + 1 }, (_, index) => (
                <span
                  className={`beat ${state.kind === "FISH_CALL" ? (index === callBeatIndex ? "heard" : "") : index < tapTimes.length ? "heard" : ""}`}
                  aria-label={`Beat ${index + 1}`}
                  key={index}
                />
              ))}
            </div>
            <p className="beat-caption">
              {state.kind === "FISH_CALL"
                ? lastInterval === undefined
                  ? "First beat"
                  : `${cadenceLabel(lastInterval)} space`
                : tapTimes.length === 0
                  ? "First tap starts your clock"
                  : `${tapTimes.length} of ${phrase.beatIntervalsMs.length + 1} echo beats`}
            </p>
          </>
        )}
        <h2 className="fishing-title">
          {state.kind === "CHORUS_INTRO"
            ? state.species.displayName
            : state.kind === "FISH_CALL"
              ? "Listen to its call"
              : state.kind === "PLAYER_ECHO"
                ? "Echo its rhythm"
                : state.kind === "LANDING"
                  ? "Harmony found"
                  : state.kind === "ESCAPED"
                    ? "A gentle goodbye"
                    : "The water answers"}
        </h2>
        {state.kind === "PLAYER_ECHO" && (
          <>
            <button
              className="fishing-primary"
              type="button"
              data-autofocus="true"
              onClick={echoBeat}
              disabled={accessibility.autoEcho}
            >
              {" "}
              {accessibility.autoEcho ? "Echo assist listening…" : "Echo beat · Space"}
            </button>
            {accessibility.callReplay && (
              <button className="fishing-secondary" type="button" onClick={replayCall}>
                Replay call · R
              </button>
            )}
          </>
        )}
      </div>
    );
  };

  return (
    <section
      className="fishing-overlay"
      aria-label="Rippleweave fishing"
      aria-modal="true"
      data-fishing-area-id={dock.areaId}
      data-fishing-dock-id={dock.dockId}
      data-fishing-habitat-id={dock.habitatId}
      role="dialog"
      ref={overlayRef}
    >
      <div className="fishing-topline">
        <div>
          <p className="fishing-kicker">{dock.label} · Rippleweave</p>
          <h2 className="fishing-title">Fishing as conversation</h2>
        </div>
        {(state.kind === "AIMING" || state.kind === "INVITATION") && (
          <button className="fishing-close" type="button" onClick={cancelPending}>
            Cancel · Esc
          </button>
        )}
      </div>
      <div className="fishing-comfort" aria-label="Fishing comfort controls">
        <label>
          Current
          <select
            aria-label="Challenge preset"
            value={presetId}
            onChange={onPresetChange}
            disabled={
              state.kind === "REQUESTING_ENCOUNTER" ||
              state.kind === "COMMITTING" ||
              recoveredCommit !== null
            }
          >
            {Object.entries(FISHING_ACCESSIBILITY_PRESETS).map(([id, preset]) => (
              <option value={id} key={id}>
                {preset.displayName}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={oneButton} onChange={onOneButtonChange} />
          One-button assist
        </label>
      </div>
      {renderStage()}
      <div className="fishing-bottomline">
        <div className="fishing-meters" aria-label="Fishing meters">
          <div className="fishing-meter">
            <span>Harmony</span>
            <div
              className="fishing-meter-track"
              role="progressbar"
              aria-label="Harmony"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={meters.harmony}
            >
              <div className="fishing-meter-fill" style={harmonyStyle} />
            </div>
            <strong>{meters.harmony}</strong>
          </div>
          <div className="fishing-meter fray">
            <span>Fray</span>
            <div
              className="fishing-meter-track"
              role="progressbar"
              aria-label="Fray"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={meters.fray}
            >
              <div className="fishing-meter-fill" style={frayStyle} />
            </div>
            <strong>{meters.fray}</strong>
          </div>
        </div>
        <p className="collection-summary">Journal · {collectionLabel}</p>
      </div>
      <p className="sr-only" aria-live="assertive">
        {announcement}
      </p>
    </section>
  );
}
