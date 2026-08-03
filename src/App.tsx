import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import { GameCanvas } from "./game/GameCanvas";
import {
  FishingOverlay,
  type FishingDockTarget,
  type FishingGateway,
  type FishingSnapshot,
} from "./game/fishing/FishingOverlay";
import { createPositionSaveScheduler } from "./game/positionSaveScheduler";
import { MobileWorldControls } from "./game/ui/MobileWorldControls";
import { WayfinderMap } from "./game/ui/WayfinderMap";
import { WorldPrompt } from "./game/ui/WorldPrompt";
import { pulseMobileAction, releaseMobileInput } from "./game/ui/worldUi";
import { worldEvents, type FishingEdgeState } from "./game/world/worldEvents";
import {
  WORLD_AREA_REGISTRY,
  type NearbyWorldInteraction,
  type PlayableAreaId,
  type WorldPosition,
} from "./world";

const PLAYER_KEY_STORAGE = "mosslight.playerKey";
const EMPTY_PROGRESS_FLAGS: readonly string[] = [];
const TERRACE_ONLY: readonly PlayableAreaId[] = ["mosslight_terrace"];
const LOCAL_INTERACTION_MESSAGES: Readonly<Record<string, string>> = {
  terrace_beacon: "The old beacon hums softly. Its mosslight is gathering strength.",
  terrace_mapboard: "The mapboard marks Reedwake to the east and a sleeping Glassway beyond.",
  terrace_bench: "You rest for a breath and listen to the terrace wildlife.",
  iven_greeting: "Iven is cataloguing the glasshouse dew and waves you toward the pool.",
  condensation_gauge: "The gauge beads with clear water. Siltglass is breathing again.",
  siltglass_bench: "The warm glass bench overlooks a chorus of condensation ripples.",
};
const EMPTY_FISHING_SNAPSHOT: FishingSnapshot = {
  state: "idle",
  speciesId: "",
  invitation: "",
  harmony: 0,
  fray: 0,
  requestedDisposition: "",
  commitStatus: "idle",
  canonicalOutcome: "",
};

type TransitionStatus = "idle" | "saving" | "traveling" | "arrived" | "error";
type ScheduledWorldPosition = WorldPosition & { readonly worldRevision: number };
type WorldVisit = {
  readonly areaId: PlayableAreaId;
  readonly worldRevision: number;
  readonly locationRevision: number | null;
};
type PendingTransition = {
  readonly key: string;
  readonly transitionId: string;
  readonly requestId: string;
  readonly sourceAreaId: PlayableAreaId;
  readonly portalId: string;
};

function getPlayerKey() {
  const existing = localStorage.getItem(PLAYER_KEY_STORAGE);
  if (existing) return existing;

  const key = crypto.randomUUID();
  localStorage.setItem(PLAYER_KEY_STORAGE, key);
  return key;
}

function friendlyWorldError(error: unknown) {
  if (error instanceof Error) return error.message;
  return "The path went quiet. Please try again.";
}

function sceneFlags(progressFlags: readonly string[]): readonly string[] {
  const flags: string[] = [];
  if (progressFlags.includes("met_olo")) flags.push("olo_intro");
  if (progressFlags.includes("glassway_marker_tuned")) flags.push("glassway_tuned");
  return flags;
}

function dockTargetFromEdge(edge: Omit<FishingEdgeState, "inRange">): FishingDockTarget {
  const area = WORLD_AREA_REGISTRY[edge.areaId];
  const dock = area.docks.find((candidate) => candidate.id === edge.dockId);
  if (!dock) throw new RangeError(`Unknown dock ${edge.dockId} in ${edge.areaId}`);
  return { ...edge, label: dock.label, x: dock.x, y: dock.y };
}

function defaultDockTarget(areaId: PlayableAreaId): FishingDockTarget {
  const dock = WORLD_AREA_REGISTRY[areaId].docks[0];
  if (!dock) throw new RangeError(`Playable area ${areaId} has no fishing dock`);
  return {
    areaId,
    dockId: dock.id,
    habitatId: dock.habitatId,
    label: dock.label,
    x: dock.x,
    y: dock.y,
  };
}

function objectiveFor(
  areaId: PlayableAreaId,
  progressFlags: readonly string[],
): { readonly title: string; readonly detail: string } {
  if (areaId === "mosslight_terrace") {
    return {
      title: "The east Reedgate",
      detail: "Follow the moss path east to reach Reedwake Crossing.",
    };
  }
  if (areaId === "reedwake_crossing") {
    if (!progressFlags.includes("met_olo")) {
      return { title: "A voice in the reeds", detail: "Speak with Olo beside the boardwalk." };
    }
    if (!progressFlags.includes("glassway_marker_tuned")) {
      return {
        title: "Tune the Glassway",
        detail: "Inspect the dark marker on Reedwake's north path.",
      };
    }
    return { title: "The Glassway is awake", detail: "Take the north path to Siltglass." };
  }
  return {
    title: "Condensation chorus",
    detail: "Explore the joined glass rooms and listen at Siltglass Pool.",
  };
}

export function App() {
  const playerKey = useMemo(getPlayerKey, []);
  const save = useQuery(api.saves.load, { playerKey });
  const ensureSave = useMutation(api.saves.ensure);
  const worldState = useQuery(api.world.getState, save ? { playerKey } : "skip");
  const ensureWorldState = useMutation(api.world.ensureState);
  const updateLocation = useMutation(api.world.updateLocation);
  const enterPortal = useMutation(api.world.enterPortal);
  const performInteraction = useMutation(api.world.performInteraction);
  const startFishing = useMutation(api.fishing.startFishing);
  const completeFishing = useMutation(api.fishing.completeFishing);
  const abandonAttempt = useMutation(api.fishing.abandonAttempt);
  const recoverOpenAttempt = useMutation(api.fishing.recoverOpenAttempt);
  const setFishingComfort = useMutation(api.fishing.setComfort);

  const [fishingSnapshot, setFishingSnapshot] = useState(EMPTY_FISHING_SNAPSHOT);
  const [nearbyInteraction, setNearbyInteraction] = useState<NearbyWorldInteraction | null>(() =>
    worldEvents.getNearbyInteraction(),
  );
  const [nearbyDock, setNearbyDock] = useState<FishingEdgeState | null>(() =>
    worldEvents.getFishingEdgeState(),
  );
  const [engagedDock, setEngagedDock] = useState<FishingEdgeState | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [transitionStatus, setTransitionStatus] = useState<TransitionStatus>("idle");
  const [transitionMessage, setTransitionMessage] = useState("");
  const [announcement, setAnnouncement] = useState("The terrace is waking.");
  const [interactionBusy, setInteractionBusy] = useState(false);
  const [observedPosition, setObservedPosition] = useState<WorldPosition | null>(null);
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
  );

  const initializationPendingRef = useRef(false);
  const schedulerRef = useRef<ReturnType<
    typeof createPositionSaveScheduler<ScheduledWorldPosition>
  > | null>(null);
  const worldStateRef = useRef(worldState);
  const fishingBusyRef = useRef(false);
  const transitionBusyRef = useRef(false);
  const pendingTransitionRef = useRef<PendingTransition | null>(null);
  const progressFlagsRef = useRef<readonly string[]>([]);
  const worldVisitRef = useRef<WorldVisit | null>(null);
  const announcedAreaRef = useRef<PlayableAreaId | null>(null);

  const readyWorld = worldState?.initialized ? worldState : undefined;
  const currentAreaId = observedPosition?.areaId ?? readyWorld?.areaId ?? "mosslight_terrace";
  const area = WORLD_AREA_REGISTRY[currentAreaId];
  const backendProgressFlags = readyWorld?.progressFlags ?? EMPTY_PROGRESS_FLAGS;
  const mappedSceneFlags = useMemo(() => sceneFlags(backendProgressFlags), [backendProgressFlags]);
  const isFishingBusy = fishingSnapshot.state !== "idle";
  const worldBusy =
    isFishingBusy ||
    interactionBusy ||
    mapOpen ||
    transitionStatus === "saving" ||
    transitionStatus === "traveling";
  const selectedDockEdge = isFishingBusy ? (engagedDock ?? nearbyDock) : nearbyDock;
  const dockTarget = useMemo(
    () =>
      selectedDockEdge ? dockTargetFromEdge(selectedDockEdge) : defaultDockTarget(currentAreaId),
    [currentAreaId, selectedDockEdge],
  );
  const fishingContext = useQuery(
    api.fishing.getContext,
    save && readyWorld ? { playerKey, habitatId: dockTarget.habitatId } : "skip",
  );
  const fishingCollection = fishingContext?.collection;
  const objective = objectiveFor(currentAreaId, backendProgressFlags);

  const fishingGateway = useMemo<FishingGateway>(
    () => ({
      startFishing,
      completeFishing,
      abandonAttempt,
      recoverOpenAttempt,
      setComfort: setFishingComfort,
    }),
    [abandonAttempt, completeFishing, recoverOpenAttempt, setFishingComfort, startFishing],
  );
  const updateFishingSnapshot = useCallback((snapshot: FishingSnapshot) => {
    setFishingSnapshot(snapshot);
  }, []);
  const closeMap = useCallback(() => setMapOpen(false), []);
  const openMap = useCallback(() => setMapOpen(true), []);
  const dismissTransition = useCallback(() => setTransitionStatus("idle"), []);

  worldStateRef.current = worldState;
  fishingBusyRef.current = isFishingBusy;
  transitionBusyRef.current = transitionStatus === "saving" || transitionStatus === "traveling";
  progressFlagsRef.current = mappedSceneFlags;

  useEffect(() => {
    if (save === null) {
      void ensureSave({ playerKey }).catch((error: unknown) => {
        console.error("Unable to initialize the game save", error);
      });
    }
  }, [ensureSave, playerKey, save]);

  useEffect(() => {
    if (!save || !worldState || worldState.initialized || initializationPendingRef.current) return;
    initializationPendingRef.current = true;
    void ensureWorldState({ playerKey })
      .catch((error: unknown) => {
        setAnnouncement(friendlyWorldError(error));
        console.error("Unable to initialize the living world", error);
      })
      .finally(() => {
        initializationPendingRef.current = false;
      });
  }, [ensureWorldState, playerKey, save, worldState]);

  useEffect(() => {
    if (!readyWorld) return;
    const position = { areaId: readyWorld.areaId, ...readyWorld.position } satisfies WorldPosition;
    worldVisitRef.current = {
      areaId: readyWorld.areaId,
      worldRevision: readyWorld.worldRevision,
      locationRevision: readyWorld.locationRevision,
    };
    setObservedPosition(position);
    worldEvents.emit("progressFlagsChanged", mappedSceneFlags);
    if (announcedAreaRef.current === null) {
      setAnnouncement(`${WORLD_AREA_REGISTRY[readyWorld.areaId].displayName} is ready.`);
    }
    announcedAreaRef.current = readyWorld.areaId;
  }, [mappedSceneFlags, readyWorld]);

  useEffect(() => {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!media) return;
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    worldEvents.emit("reducedMotionChanged", reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    const scheduler = createPositionSaveScheduler<ScheduledWorldPosition>({
      save: async ({ areaId, worldRevision, x, y, facing }) => {
        const visit = worldVisitRef.current;
        if (
          !visit ||
          visit.areaId !== areaId ||
          visit.worldRevision !== worldRevision ||
          visit.locationRevision === null
        ) {
          return;
        }
        const result = await updateLocation({
          playerKey,
          areaId,
          worldRevision,
          expectedLocationRevision: visit.locationRevision,
          x,
          y,
          facing,
        });
        const currentVisit = worldVisitRef.current;
        if (
          currentVisit?.areaId === result.areaId &&
          currentVisit.worldRevision === result.worldRevision
        ) {
          worldVisitRef.current = {
            areaId: result.areaId,
            worldRevision: result.worldRevision,
            locationRevision: result.locationRevision,
          };
        }
      },
      onError: (error) => {
        setAnnouncement("Your last few steps will be saved when the path reconnects.");
        console.error("Unable to save world position", error);
      },
    });
    schedulerRef.current = scheduler;
    const onPosition = (position: WorldPosition) => {
      setObservedPosition(position);
      const state = worldStateRef.current;
      if (!state?.initialized || state.areaId !== position.areaId) return;
      scheduler.push({ ...position, worldRevision: state.worldRevision });
    };
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") void scheduler.flush();
    };
    worldEvents.on("positionChanged", onPosition);
    window.addEventListener("pagehide", scheduler.flush);
    document.addEventListener("visibilitychange", flushWhenHidden);
    return () => {
      worldEvents.off("positionChanged", onPosition);
      window.removeEventListener("pagehide", scheduler.flush);
      document.removeEventListener("visibilitychange", flushWhenHidden);
      if (schedulerRef.current === scheduler) schedulerRef.current = null;
      void scheduler.flush();
    };
  }, [playerKey, updateLocation]);

  useEffect(() => {
    const onNearby = (interaction: NearbyWorldInteraction | null) =>
      setNearbyInteraction(interaction);
    const onDock = (edge: FishingEdgeState | null) => setNearbyDock(edge);
    const onFishingRequested = (dock: Omit<FishingEdgeState, "inRange">) => {
      setEngagedDock({ ...dock, inRange: true });
    };
    const onMapRequested = () => {
      if (fishingBusyRef.current || transitionBusyRef.current) {
        setAnnouncement("Finish the current conversation before opening the Wayfinder.");
        return;
      }
      setMapOpen((open) => !open);
    };
    worldEvents.on("nearbyInteractionChanged", onNearby);
    worldEvents.on("fishingEdgeChanged", onDock);
    worldEvents.on("fishingRequested", onFishingRequested);
    worldEvents.on("mapRequested", onMapRequested);
    return () => {
      worldEvents.off("nearbyInteractionChanged", onNearby);
      worldEvents.off("fishingEdgeChanged", onDock);
      worldEvents.off("fishingRequested", onFishingRequested);
      worldEvents.off("mapRequested", onMapRequested);
    };
  }, []);

  useEffect(() => {
    if (fishingSnapshot.state === "idle") setEngagedDock(null);
  }, [fishingSnapshot.state]);

  useEffect(() => {
    const onTravelRequested = async ({
      sourceAreaId,
      portalId,
      requestId,
    }: {
      readonly sourceAreaId: PlayableAreaId;
      readonly portalId: string;
      readonly requestId: string;
    }) => {
      const state = worldStateRef.current;
      const fail = (message: string) => {
        setTransitionStatus("error");
        setTransitionMessage(message);
        setAnnouncement(message);
        worldEvents.emit("travelFailed", { requestId, sourceAreaId, portalId, message });
      };
      if (!state?.initialized || state.areaId !== sourceAreaId) {
        fail("That path no longer begins here.");
        return;
      }
      if (fishingBusyRef.current) {
        fail("Finish or release the current fish before taking the path.");
        return;
      }
      if (transitionBusyRef.current) return;

      const key = `${sourceAreaId}:${portalId}:${state.worldRevision}`;
      const pending = pendingTransitionRef.current;
      const request =
        pending?.key === key
          ? { ...pending, requestId }
          : {
              key,
              transitionId: crypto.randomUUID(),
              requestId,
              sourceAreaId,
              portalId,
            };
      pendingTransitionRef.current = request;
      transitionBusyRef.current = true;
      setTransitionStatus("saving");
      setTransitionMessage("Saving your place…");
      releaseMobileInput();

      try {
        await schedulerRef.current?.flush();
        setTransitionStatus("traveling");
        setTransitionMessage("Following the mosslight path…");
        const result = await enterPortal({
          playerKey,
          transitionId: request.transitionId,
          fromAreaId: sourceAreaId,
          portalId,
          worldRevision: state.worldRevision,
        });
        const position = { areaId: result.areaId, ...result.position } satisfies WorldPosition;
        worldVisitRef.current = {
          areaId: result.areaId,
          worldRevision: result.worldRevision,
          locationRevision: null,
        };
        worldEvents.emit("travelResolved", {
          requestId,
          sourceAreaId,
          portalId,
          areaId: result.areaId,
          spawnId: result.spawnId,
          position,
          flags: progressFlagsRef.current,
        });
        pendingTransitionRef.current = null;
        setObservedPosition(position);
        setMapOpen(false);
        setTransitionStatus("arrived");
        setTransitionMessage(`Arrived at ${WORLD_AREA_REGISTRY[result.areaId].displayName}.`);
        setAnnouncement(`Arrived at ${WORLD_AREA_REGISTRY[result.areaId].displayName}.`);
        window.setTimeout(() => setTransitionStatus("idle"), reducedMotion ? 0 : 900);
      } catch (error: unknown) {
        fail(friendlyWorldError(error));
      } finally {
        transitionBusyRef.current = false;
      }
    };
    worldEvents.on("travelRequested", onTravelRequested);
    return () => worldEvents.off("travelRequested", onTravelRequested);
  }, [enterPortal, playerKey, reducedMotion]);

  useEffect(() => {
    const onInteractionRequested = async ({
      areaId,
      interactionId,
    }: {
      readonly areaId: PlayableAreaId;
      readonly interactionId: string;
    }) => {
      const state = worldStateRef.current;
      if (!state?.initialized || state.areaId !== areaId || fishingBusyRef.current) return;
      if (interactionId !== "olo_intro" && interactionId !== "glassway_marker") {
        setAnnouncement(
          LOCAL_INTERACTION_MESSAGES[interactionId] ?? "You pause and take in the living world.",
        );
        return;
      }
      setInteractionBusy(true);
      releaseMobileInput();
      try {
        const result = await performInteraction({
          playerKey,
          areaId,
          interactionId,
          worldRevision: state.worldRevision,
        });
        const flags = new Set(progressFlagsRef.current);
        if (result.interactionId === "olo_intro") {
          flags.add("olo_intro");
          setAnnouncement(
            result.status === "already_completed"
              ? "Olo reminds you that the north Glassway listens for a patient hand."
              : "Olo shows you how to wake the Glassway marker.",
          );
        } else {
          flags.add("olo_intro");
          flags.add("glassway_tuned");
          setAnnouncement("The Glassway wakes. Siltglass Conservatory is now reachable.");
        }
        const nextFlags = [...flags];
        progressFlagsRef.current = nextFlags;
        worldEvents.emit("progressFlagsChanged", nextFlags);
      } catch (error: unknown) {
        setAnnouncement(friendlyWorldError(error));
      } finally {
        setInteractionBusy(false);
      }
    };
    worldEvents.on("interactionRequested", onInteractionRequested);
    return () => worldEvents.off("interactionRequested", onInteractionRequested);
  }, [performInteraction, playerKey]);

  const retryTransition = useCallback(() => {
    const pending = pendingTransitionRef.current;
    if (!pending) {
      setTransitionStatus("idle");
      return;
    }
    setTransitionStatus("idle");
    pulseMobileAction("interact");
  }, []);

  return (
    <main className="game-shell">
      <header className="game-header">
        <div>
          <p className="eyebrow">A cozy restoration tale</p>
          <h1>{area.displayName}</h1>
          <p className="region-subtitle">{area.subtitle}</p>
        </div>
        <div className="save-state" aria-live="polite">
          <span className={readyWorld ? "status-dot ready" : "status-dot"} />
          {readyWorld ? "Convex world connected" : "Preparing the living world…"}
        </div>
      </header>

      <section
        className="play-area"
        data-fishing-canonical-outcome={fishingSnapshot.canonicalOutcome}
        data-fishing-commit-status={fishingSnapshot.commitStatus}
        data-fishing-fray={fishingSnapshot.fray}
        data-fishing-habitat-id={dockTarget.habitatId}
        data-fishing-harmony={fishingSnapshot.harmony}
        data-fishing-invitation={fishingSnapshot.invitation}
        data-fishing-requested-disposition={fishingSnapshot.requestedDisposition}
        data-fishing-species-id={fishingSnapshot.speciesId}
        data-fishing-state={fishingSnapshot.state}
        data-world-area-id={currentAreaId}
        data-world-interaction-id={nearbyInteraction?.id ?? ""}
        data-world-player-facing={observedPosition?.facing ?? readyWorld?.position.facing ?? "down"}
        data-world-player-x={observedPosition?.x ?? readyWorld?.position.x ?? ""}
        data-world-player-y={observedPosition?.y ?? readyWorld?.position.y ?? ""}
        data-world-progress-flags={backendProgressFlags.join(",")}
        data-world-transition={transitionStatus}
      >
        {save && readyWorld ? (
          <GameCanvas
            day={save.day}
            initialAreaId={readyWorld.areaId}
            initialPosition={readyWorld.position}
            initialSpawnId={readyWorld.spawnId}
            reducedMotion={reducedMotion}
            worldFlags={mappedSceneFlags}
          />
        ) : (
          <div className="game-loading" role="status">
            Waking the paths, wildlife, and water…
          </div>
        )}

        {save && readyWorld && (
          <FishingOverlay
            collection={fishingCollection}
            context={fishingContext}
            day={save.day}
            dock={dockTarget}
            gateway={fishingGateway}
            onSnapshot={updateFishingSnapshot}
            playerKey={playerKey}
          />
        )}

        <WorldPrompt interaction={nearbyInteraction} busy={worldBusy} />

        <aside className="hud" aria-label="World status">
          <div className="day-card">
            <span>Day</span>
            <strong>{save?.day ?? 1}</strong>
          </div>
          <dl>
            <div>
              <dt>Stamina</dt>
              <dd>{save?.stamina ?? 10} / 10</dd>
            </div>
            <div>
              <dt>Shells</dt>
              <dd>{save?.coins ?? 24}</dd>
            </div>
            <div>
              <dt>Region</dt>
              <dd>{area.displayName}</dd>
            </div>
          </dl>
          <div className="quest-card">
            <span>{objective.title}</span>
            <p>{objective.detail}</p>
          </div>
          <div className="collection-card" aria-label="Fish collection summary">
            <span>Field journal</span>
            <strong>
              {fishingCollection?.discoveredSpecies ?? 0} /{" "}
              {fishingCollection?.catalogSpecies ?? 324}
            </strong>
            <small>species discovered</small>
          </div>
          <button
            className="wayfinder-trigger"
            disabled={isFishingBusy || transitionBusyRef.current}
            onClick={openMap}
            type="button"
          >
            Open Wayfinder · M
          </button>
          <p className="controls">
            Move with WASD, arrows, stick, or the touch pad. Press E to interact.
          </p>
        </aside>

        <MobileWorldControls disabled={worldBusy} />

        {transitionStatus !== "idle" && (
          <section
            aria-live="assertive"
            className={`world-transition world-transition-${transitionStatus}`}
            data-transition-status={transitionStatus}
            role={transitionStatus === "error" ? "alert" : "status"}
          >
            <strong>
              {transitionStatus === "error" ? "The path is still here" : "Wayfinding"}
            </strong>
            <p>{transitionMessage}</p>
            {transitionStatus === "error" && (
              <div>
                <button onClick={retryTransition} type="button">
                  Try path again
                </button>
                <button onClick={dismissTransition} type="button">
                  Continue exploring
                </button>
              </div>
            )}
          </section>
        )}

        <WayfinderMap
          currentAreaId={currentAreaId}
          onClose={closeMap}
          open={mapOpen}
          unlockedAreaIds={readyWorld?.unlockedAreaIds ?? TERRACE_ONLY}
        />
        <p className="sr-only" aria-atomic="true" aria-live="polite">
          {announcement}
        </p>
      </section>
    </main>
  );
}
