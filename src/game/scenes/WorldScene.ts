import * as Phaser from "phaser";
import {
  WILDLIFE_FIXED_TICK_MS,
  calculateWorldMovement,
  createWildlifeStates,
  getPlayableArea,
  getWorldSpawn,
  isWalkablePoint,
  nearestWorldInteraction,
  resolveWorldMovement,
  stepWildlife,
  type AreaDefinition,
  type NearbyWorldInteraction,
  type PlayableAreaId,
  type WildlifeState,
  type WorldPosition,
} from "../../world";
import { gameEvents, type Facing, type FishingWorldState, type PlayerPosition } from "../events";
import { buildAreaVisuals, type AreaVisuals } from "../world/rendering";
import { combineWorldDirection, readWorldGamepad } from "../world/input";
import { writeWorldObservability } from "../world/observability";
import { WorldTravelCoordinator } from "../world/travelLifecycle";
import { createWildlifeActor } from "../world/wildlifeRendering";
import {
  worldEvents,
  type FishingEdgeState,
  type MobileWorldInput,
  type WorldTravelFailure,
  type WorldTravelResolution,
} from "../world/worldEvents";

const PLAYER_SPEED = 190;
const MAX_FRAME_DELTA_MS = 50;

export type WorldSceneOptions = {
  readonly initialAreaId: PlayableAreaId;
  readonly initialPosition: PlayerPosition;
  readonly initialSpawnId?: string;
  readonly day: number;
  readonly flags: readonly string[];
  readonly reducedMotion: boolean;
};

type NpcActor = {
  readonly definitionIndex: number;
  readonly container: Phaser.GameObjects.Container;
};

export class WorldScene extends Phaser.Scene {
  private area: AreaDefinition;
  private player?: Phaser.GameObjects.Container;
  private cursors?: Phaser.Types.Input.Keyboard.CursorKeys;
  private keys?: Record<"up" | "down" | "left" | "right", Phaser.Input.Keyboard.Key>;
  private interactKey?: Phaser.Input.Keyboard.Key;
  private mapKey?: Phaser.Input.Keyboard.Key;
  private facing: Facing;
  private visuals?: AreaVisuals;
  private prompt?: Phaser.GameObjects.Text;
  private areaTitle?: Phaser.GameObjects.Text;
  private fishingGraphics?: Phaser.GameObjects.Graphics;
  private labelObjects: Phaser.GameObjects.Text[] = [];
  private wildlifeStates: readonly WildlifeState[] = [];
  private wildlifeActors = new Map<string, Phaser.GameObjects.Container>();
  private npcActors: NpcActor[] = [];
  private wildlifeAccumulatorMs = 0;
  private wildlifeTick = 0;
  private npcTick = 0;
  private nearestInteraction: NearbyWorldInteraction | null = null;
  private currentFishingEdge: FishingEdgeState | null = null;
  private flags: Set<string>;
  private reducedMotion: boolean;
  private mobileInput: MobileWorldInput = {
    horizontal: 0,
    vertical: 0,
    interactPressed: false,
    mapPressed: false,
  };
  private previousGamepadButtons: readonly boolean[] = [];
  private fishingActive = false;
  private mapOpen = false;
  private transitionInProgress = false;
  private pendingTransitionTimer?: Phaser.Time.TimerEvent;
  private readonly travel = new WorldTravelCoordinator();
  private lastEmittedPosition = "";
  private fishingWorldState: FishingWorldState = {
    active: false,
    castRange: null,
    harmony: 0,
    fray: 0,
  };

  private readonly onFishingWorldState = (state: FishingWorldState) => {
    this.fishingWorldState = state;
    this.fishingActive = state.active;
    this.drawFishingWater();
  };
  private readonly onTravelResolved = (resolution: WorldTravelResolution) => {
    if (!this.travel.acceptResolution(resolution)) return;
    if (resolution.flags) this.flags = new Set(resolution.flags);
    const position =
      resolution.position?.areaId === resolution.areaId ? resolution.position : undefined;
    this.transitionToArea(resolution.areaId, resolution.spawnId, position);
  };
  private readonly onTravelFailed = (failure: WorldTravelFailure) => {
    if (!this.travel.acceptFailure(failure)) return;
    this.setPromptText(failure.message);
    this.syncObservability();
  };
  private readonly onProgressFlagsChanged = (flags: readonly string[]) => {
    this.flags = new Set(flags);
    this.updateNearbyInteraction();
  };
  private readonly onMobileInput = (input: MobileWorldInput) => {
    this.mobileInput = input;
  };
  private readonly onReducedMotionChanged = (reducedMotion: boolean) => {
    if (this.reducedMotion === reducedMotion) return;
    this.reducedMotion = reducedMotion;
    this.rebuildArea(
      this.player ? { x: this.player.x, y: this.player.y, facing: this.facing } : undefined,
    );
  };
  private readonly onMapVisibilityChanged = (open: boolean) => {
    this.mapOpen = open;
    this.syncObservability();
  };

  constructor(private readonly options: WorldSceneOptions) {
    super("world");
    this.area = getPlayableArea(options.initialAreaId);
    this.facing = options.initialPosition.facing;
    this.flags = new Set(options.flags);
    this.reducedMotion = options.reducedMotion;
  }

  create() {
    this.player = this.createPlayer();
    this.prompt = this.add
      .text(0, 0, "", {
        color: "#fff4d9",
        backgroundColor: "#173f3b",
        fontFamily: "ui-monospace, monospace",
        fontSize: "13px",
        padding: { x: 10, y: 7 },
        align: "center",
      })
      .setOrigin(0.5)
      .setDepth(40)
      .setVisible(false);
    this.areaTitle = this.add
      .text(24, 22, "", {
        color: "#fff4d9",
        backgroundColor: "#102b29dd",
        fontFamily: "Georgia, serif",
        fontSize: "21px",
        padding: { x: 13, y: 9 },
      })
      .setScrollFactor(0)
      .setDepth(50);
    this.fishingGraphics = this.add.graphics().setDepth(18);
    this.configureInput();
    this.bindEvents();

    const requestedSpawn = this.options.initialSpawnId
      ? getWorldSpawn(this.area.id, this.options.initialSpawnId)
      : undefined;
    const initial = requestedSpawn ?? this.options.initialPosition;
    this.rebuildArea({ x: initial.x, y: initial.y, facing: initial.facing });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.shutdownWorld());
  }

  update(_time: number, delta: number) {
    if (!this.player) return;
    this.updateNearbyInteraction();
    this.updateFishingEdge();
    const gamepad = this.readGamepad();
    const keyboardInteract = this.interactKey
      ? Phaser.Input.Keyboard.JustDown(this.interactKey)
      : false;
    const keyboardMap = this.mapKey ? Phaser.Input.Keyboard.JustDown(this.mapKey) : false;
    if (
      !this.fishingActive &&
      !this.isWorldLocked() &&
      (keyboardMap || gamepad.mapPressed || this.mobileInput.mapPressed)
    ) {
      worldEvents.emit("mapRequested", {
        areaId: this.area.id,
        atTravelNode: this.nearestInteraction?.kind === "travel",
      });
    }
    if (
      !this.mapOpen &&
      (keyboardInteract || gamepad.interactPressed || this.mobileInput.interactPressed)
    ) {
      this.activateNearestInteraction();
    }
    this.mobileInput = { ...this.mobileInput, interactPressed: false, mapPressed: false };
    if (!this.fishingActive && !this.mapOpen && !this.isWorldLocked()) {
      this.updateMovement(delta, gamepad.horizontal, gamepad.vertical);
    }
    this.updateAmbient(delta);
  }

  private configureInput() {
    if (!this.input.keyboard) return;
    this.cursors = this.input.keyboard.createCursorKeys();
    this.keys = this.input.keyboard.addKeys({
      up: Phaser.Input.Keyboard.KeyCodes.W,
      down: Phaser.Input.Keyboard.KeyCodes.S,
      left: Phaser.Input.Keyboard.KeyCodes.A,
      right: Phaser.Input.Keyboard.KeyCodes.D,
    }) as typeof this.keys;
    this.interactKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.E);
    this.mapKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.M);
  }

  private bindEvents() {
    gameEvents.on("fishingWorldState", this.onFishingWorldState);
    worldEvents.on("travelResolved", this.onTravelResolved);
    worldEvents.on("travelFailed", this.onTravelFailed);
    worldEvents.on("progressFlagsChanged", this.onProgressFlagsChanged);
    worldEvents.on("mobileInput", this.onMobileInput);
    worldEvents.on("reducedMotionChanged", this.onReducedMotionChanged);
    worldEvents.on("mapVisibilityChanged", this.onMapVisibilityChanged);
  }

  private shutdownWorld() {
    gameEvents.off("fishingWorldState", this.onFishingWorldState);
    worldEvents.off("travelResolved", this.onTravelResolved);
    worldEvents.off("travelFailed", this.onTravelFailed);
    worldEvents.off("progressFlagsChanged", this.onProgressFlagsChanged);
    worldEvents.off("mobileInput", this.onMobileInput);
    worldEvents.off("reducedMotionChanged", this.onReducedMotionChanged);
    worldEvents.off("mapVisibilityChanged", this.onMapVisibilityChanged);
    worldEvents.clearTransientState();
    this.travel.clear();
    this.pendingTransitionTimer?.remove(false);
    this.pendingTransitionTimer = undefined;
    this.transitionInProgress = false;
    this.destroyAreaObjects();
  }

  private transitionToArea(areaId: PlayableAreaId, spawnId: string, position?: WorldPosition) {
    this.pendingTransitionTimer?.remove(false);
    this.pendingTransitionTimer = undefined;
    this.transitionInProgress = true;
    const nextArea = getPlayableArea(areaId);
    const spawn = getWorldSpawn(areaId, spawnId) ?? getWorldSpawn(areaId, nextArea.defaultSpawnId);
    if (!spawn) throw new RangeError(`No valid spawn for ${areaId}`);
    const destination = position ?? { areaId, x: spawn.x, y: spawn.y, facing: spawn.facing };
    const apply = () => {
      this.pendingTransitionTimer = undefined;
      this.area = nextArea;
      this.rebuildArea(destination);
      this.transitionInProgress = false;
      if (!this.reducedMotion) this.cameras.main.fadeIn(180, 7, 26, 25);
    };
    if (this.reducedMotion) apply();
    else {
      this.cameras.main.fadeOut(180, 7, 26, 25);
      this.pendingTransitionTimer = this.time.delayedCall(185, apply);
    }
  }

  private rebuildArea(position?: PlayerPosition) {
    if (!this.player || !this.prompt || !this.areaTitle || !this.fishingGraphics) return;
    this.destroyAreaObjects();
    this.cameras.main.setBackgroundColor(this.area.palette.background);
    this.cameras.main.setBounds(0, 0, this.area.width, this.area.height);
    this.visuals = buildAreaVisuals(this, this.area, this.reducedMotion);
    this.createAreaLabels();
    this.createWildlifeActors();
    this.createNpcActors();
    const defaultSpawn = getWorldSpawn(this.area.id, this.area.defaultSpawnId);
    const candidate = position ?? defaultSpawn;
    if (!candidate) throw new RangeError(`Missing default spawn for ${this.area.id}`);
    const resolved = isWalkablePoint(this.area, candidate) ? candidate : defaultSpawn;
    if (!resolved) throw new RangeError(`No walkable position for ${this.area.id}`);
    this.player.setPosition(resolved.x, resolved.y).setDepth(12);
    this.facing = candidate.facing;
    this.player.setScale(this.facing === "left" ? -1 : 1, 1);
    this.cameras.main.startFollow(
      this.player,
      true,
      this.reducedMotion ? 1 : 0.09,
      this.reducedMotion ? 1 : 0.09,
    );
    this.cameras.main.setZoom(this.area.id === "reedwake_crossing" ? 1.05 : 1.15);
    this.areaTitle.setText(`${this.area.displayName}\n${this.area.subtitle}`);
    this.prompt.setVisible(false);
    this.nearestInteraction = null;
    worldEvents.emit("fishingEdgeChanged", null);
    gameEvents.emit("fishingEdgeChanged", { inRange: false });
    this.currentFishingEdge = null;
    this.wildlifeAccumulatorMs = 0;
    this.wildlifeTick = 0;
    this.lastEmittedPosition = "";
    this.emitPosition();
    this.updateNearbyInteraction();
    this.updateFishingEdge();
    this.syncObservability();
  }

  private destroyAreaObjects() {
    this.visuals?.destroy();
    this.visuals = undefined;
    for (const label of this.labelObjects) label.destroy();
    this.labelObjects = [];
    for (const actor of this.wildlifeActors.values()) actor.destroy();
    this.wildlifeActors.clear();
    for (const actor of this.npcActors) actor.container.destroy();
    this.npcActors = [];
    this.fishingGraphics?.clear();
  }

  private createAreaLabels() {
    const entries = [
      ...this.area.portals.map((portal) => ({ x: portal.x, y: portal.y - 62, text: portal.label })),
      ...this.area.docks.map((dock) => ({
        x: dock.x,
        y: dock.y - 42,
        text: dock.label.replace("Listen at ", "").replace("Listen in the ", ""),
      })),
      ...this.area.npcs.map((npc) => ({
        x: npc.anchors[0]?.x ?? 0,
        y: (npc.anchors[0]?.y ?? 0) - 42,
        text: npc.displayName,
      })),
    ];
    this.labelObjects = entries.map((entry) =>
      this.add
        .text(entry.x, entry.y, entry.text.toUpperCase(), {
          color: "#f1ddb1",
          fontFamily: "ui-monospace, monospace",
          fontSize: "11px",
          letterSpacing: 1,
          backgroundColor: "#10292599",
          padding: { x: 5, y: 3 },
        })
        .setOrigin(0.5)
        .setDepth(16),
    );
  }

  private createWildlifeActors() {
    this.wildlifeStates = createWildlifeStates({
      area: this.area,
      day: this.options.day,
      reducedMotion: this.reducedMotion,
    });
    for (const state of this.wildlifeStates) {
      this.wildlifeActors.set(state.id, createWildlifeActor(this, state));
    }
  }

  private createNpcActors() {
    this.npcActors = this.area.npcs.flatMap((npc, definitionIndex) => {
      const anchor = npc.anchors[0];
      if (!anchor) return [];
      const shadow = this.add.ellipse(0, 14, 23, 8, 0x071a19, 0.38);
      const coat = this.add.rectangle(0, 0, 18, 27, npc.color).setStrokeStyle(2, 0x3d3431);
      const head = this.add.circle(0, -17, 8, 0xe5b88d).setStrokeStyle(2, 0x493532);
      return [
        {
          definitionIndex,
          container: this.add.container(anchor.x, anchor.y, [shadow, coat, head]).setDepth(11),
        },
      ];
    });
  }

  private updateMovement(delta: number, gamepadHorizontal: number, gamepadVertical: number) {
    if (!this.player) return;
    const keyboardHorizontal =
      Number(Boolean(this.cursors?.right?.isDown || this.keys?.right?.isDown)) -
      Number(Boolean(this.cursors?.left?.isDown || this.keys?.left?.isDown));
    const keyboardVertical =
      Number(Boolean(this.cursors?.down?.isDown || this.keys?.down?.isDown)) -
      Number(Boolean(this.cursors?.up?.isDown || this.keys?.up?.isDown));
    const { horizontal, vertical } = combineWorldDirection(
      { horizontal: keyboardHorizontal, vertical: keyboardVertical },
      { horizontal: gamepadHorizontal, vertical: gamepadVertical },
      this.mobileInput,
      this.fishingActive || this.mapOpen || this.travel.locked,
    );
    if (horizontal === 0 && vertical === 0) return;
    const distance = PLAYER_SPEED * (Math.min(delta, MAX_FRAME_DELTA_MS) / 1_000);
    const proposed = calculateWorldMovement({
      horizontal,
      vertical,
      distance,
      facing: this.facing,
    });
    const resolved = resolveWorldMovement({
      area: this.area,
      current: { x: this.player.x, y: this.player.y },
      delta: proposed.delta,
    });
    this.player.setPosition(resolved.x, resolved.y);
    this.facing = proposed.facing;
    if (horizontal !== 0) this.player.setScale(horizontal < 0 ? -1 : 1, 1);
    this.emitPosition();
  }

  private updateAmbient(delta: number) {
    if (!this.player) return;
    this.wildlifeAccumulatorMs += Math.min(delta, MAX_FRAME_DELTA_MS);
    while (this.wildlifeAccumulatorMs >= WILDLIFE_FIXED_TICK_MS) {
      this.wildlifeAccumulatorMs -= WILDLIFE_FIXED_TICK_MS;
      this.wildlifeTick += 1;
      this.npcTick += 1;
      this.wildlifeStates = stepWildlife({
        area: this.area,
        states: this.wildlifeStates,
        player: { x: this.player.x, y: this.player.y },
        tick: this.wildlifeTick,
        reducedMotion: this.reducedMotion,
        simulationBounds: {
          minX: this.cameras.main.worldView.left,
          maxX: this.cameras.main.worldView.right,
          minY: this.cameras.main.worldView.top,
          maxY: this.cameras.main.worldView.bottom,
        },
      });
      this.updateNpcActors();
    }
    for (const state of this.wildlifeStates) {
      const actor = this.wildlifeActors.get(state.id);
      if (!actor) continue;
      actor.setVisible(
        Phaser.Geom.Rectangle.Overlaps(
          this.cameras.main.worldView,
          new Phaser.Geom.Rectangle(state.x - 80, state.y - 80, 160, 160),
        ),
      );
      if (state.sleeping) continue;
      actor.setPosition(state.x, state.y);
      if (!this.reducedMotion) {
        const phase = (this.wildlifeTick + state.anchorIndex) / 7;
        actor.rotation =
          state.behavior === "flutter" || state.behavior === "glow"
            ? Math.sin(phase * 2) * 0.11
            : state.behavior === "dart"
              ? Math.sin(phase) * 0.2
              : Math.sin(phase) * 0.035;
        actor.scaleY = state.behavior === "hop" ? 1 + Math.max(0, Math.sin(phase)) * 0.12 : 1;
      }
    }
  }

  private updateNpcActors() {
    for (const actor of this.npcActors) {
      const definition = this.area.npcs[actor.definitionIndex];
      if (!definition || definition.anchors.length === 0) continue;
      const anchorIndex = Math.floor(this.npcTick / 45) % definition.anchors.length;
      const target = definition.anchors[anchorIndex];
      if (!target) continue;
      const distance = this.reducedMotion ? 0 : 1.6;
      const dx = target.x - actor.container.x;
      const dy = target.y - actor.container.y;
      const length = Math.hypot(dx, dy);
      if (length > distance && distance > 0)
        actor.container.setPosition(
          actor.container.x + (dx / length) * distance,
          actor.container.y + (dy / length) * distance,
        );
    }
  }

  private updateNearbyInteraction() {
    if (!this.player || !this.prompt) return;
    const next = nearestWorldInteraction({
      area: this.area,
      player: { x: this.player.x, y: this.player.y },
      flags: this.flags,
    });
    if (
      next !== null &&
      this.nearestInteraction !== null &&
      next.id === this.nearestInteraction.id &&
      next.locked === this.nearestInteraction.locked
    ) {
      return;
    }
    this.nearestInteraction = next;
    worldEvents.emit("nearbyInteractionChanged", next);
    if (!next) this.prompt.setVisible(false);
    else {
      this.prompt
        .setPosition(next.x, next.y - 54)
        .setText(`E  ${next.label.toUpperCase()}`)
        .setVisible(true);
    }
    this.syncObservability();
  }

  private updateFishingEdge() {
    if (!this.player) return;
    const nearestDock = this.area.docks
      .map((dock) => ({
        dock,
        distance: Math.hypot(this.player!.x - dock.x, this.player!.y - dock.y),
      }))
      .filter(({ dock, distance }) => distance <= dock.radius)
      .sort(
        (left, right) =>
          left.distance - right.distance || left.dock.id.localeCompare(right.dock.id),
      )[0]?.dock;
    const next: FishingEdgeState | null = nearestDock
      ? {
          inRange: true,
          areaId: this.area.id,
          dockId: nearestDock.id,
          habitatId: nearestDock.habitatId,
        }
      : null;
    if (
      (next === null && this.currentFishingEdge === null) ||
      (next !== null &&
        this.currentFishingEdge !== null &&
        next.dockId === this.currentFishingEdge.dockId)
    ) {
      return;
    }
    this.currentFishingEdge = next;
    worldEvents.emit("fishingEdgeChanged", next);
    gameEvents.emit("fishingEdgeChanged", { inRange: next !== null });
    this.syncObservability();
  }

  private activateNearestInteraction() {
    const interaction = this.nearestInteraction;
    if (!interaction || this.fishingActive || this.isWorldLocked()) return;
    if (interaction.kind === "travel") {
      if (interaction.locked || !interaction.portalId) {
        this.setPromptText(interaction.label);
        return;
      }
      const request = this.travel.begin(this.area.id, interaction.portalId);
      if (!request) return;
      this.setPromptText("Checking the wayfinder…");
      worldEvents.emit("travelRequested", request);
      this.syncObservability();
      return;
    }
    if (interaction.kind === "fishing" && interaction.dockId && interaction.habitatId) {
      const request = {
        areaId: this.area.id,
        dockId: interaction.dockId,
        habitatId: interaction.habitatId,
      };
      worldEvents.emit("fishingRequested", request);
      gameEvents.emit("fishingRequested", undefined);
      return;
    }
    if (interaction.locked) {
      this.setPromptText(interaction.label);
      return;
    }
    if (interaction.interactionId) {
      worldEvents.emit("interactionRequested", {
        areaId: this.area.id,
        interactionId: interaction.interactionId,
      });
    }
  }

  private readGamepad(): {
    readonly horizontal: number;
    readonly vertical: number;
    readonly interactPressed: boolean;
    readonly mapPressed: boolean;
  } {
    const gamepad = typeof navigator === "undefined" ? undefined : navigator.getGamepads?.()[0];
    if (!gamepad) {
      this.previousGamepadButtons = [];
      return { horizontal: 0, vertical: 0, interactPressed: false, mapPressed: false };
    }
    const buttons = gamepad.buttons.map((button) => button.pressed);
    const result = readWorldGamepad({ axes: gamepad.axes, buttons }, this.previousGamepadButtons);
    this.previousGamepadButtons = buttons;
    return result;
  }

  private drawFishingWater() {
    if (!this.fishingGraphics) return;
    this.fishingGraphics.clear();
    if (!this.fishingWorldState.active || !this.currentFishingEdge) return;
    const dock = this.area.docks.find(
      (candidate) => candidate.id === this.currentFishingEdge?.dockId,
    );
    if (!dock) return;
    const offset =
      this.fishingWorldState.castRange === "near"
        ? 46
        : this.fishingWorldState.castRange === "far"
          ? 170
          : 108;
    const targetX = dock.x + offset;
    const targetY = dock.y + 90;
    this.fishingGraphics.lineStyle(3, 0xf5d07c, 0.92).lineBetween(dock.x, dock.y, targetX, targetY);
    this.fishingGraphics
      .lineStyle(4, 0x7fe0d5, 0.85)
      .strokeCircle(targetX, targetY, 18 * (1 + this.fishingWorldState.harmony / 140));
    this.fishingGraphics
      .lineStyle(2, 0xf18c78, 0.7)
      .strokeCircle(targetX, targetY, 30 + this.fishingWorldState.fray / 5);
  }

  private emitPosition() {
    if (!this.player) return;
    const position: WorldPosition = {
      areaId: this.area.id,
      x: Math.round(this.player.x),
      y: Math.round(this.player.y),
      facing: this.facing,
    };
    const key = `${position.areaId}:${position.x}:${position.y}:${position.facing}`;
    if (key === this.lastEmittedPosition) return;
    this.lastEmittedPosition = key;
    worldEvents.emit("positionChanged", position);
    gameEvents.emit("playerPosition", position);
    this.syncObservability();
  }

  private setPromptText(message: string) {
    if (!this.prompt) return;
    const anchor = this.nearestInteraction ?? { x: this.player?.x ?? 0, y: this.player?.y ?? 0 };
    this.prompt
      .setPosition(anchor.x, anchor.y - 54)
      .setText(message.toUpperCase())
      .setVisible(true);
  }

  private syncObservability() {
    const container = this.game.canvas.parentElement;
    if (!container) return;
    writeWorldObservability(container.dataset, {
      areaId: this.area.id,
      interactionId: this.nearestInteraction?.id ?? "",
      interactionKind: this.nearestInteraction?.kind ?? "",
      dockId: this.currentFishingEdge?.dockId ?? "",
      habitatId: this.currentFishingEdge?.habitatId ?? "",
      pendingPortalId: this.travel.pending?.portalId ?? "",
      pendingRequestId: this.travel.pending?.requestId ?? "",
      mapOpen: this.mapOpen,
      wildlifeCount: this.wildlifeStates.length,
      sleepingWildlifeCount: this.wildlifeStates.filter((state) => state.sleeping).length,
      player: this.player ? { x: this.player.x, y: this.player.y, facing: this.facing } : undefined,
    });
  }

  private isWorldLocked(): boolean {
    return this.travel.locked || this.transitionInProgress;
  }

  private createPlayer() {
    const shadow = this.add.ellipse(0, 16, 26, 10, 0x0a1c1a, 0.45);
    const coat = this.add.rectangle(0, 0, 20, 30, 0xf07b63).setStrokeStyle(2, 0x642f38);
    const head = this.add.circle(0, -19, 10, 0xf5c99b).setStrokeStyle(2, 0x4d3432);
    const hood = this.add.arc(0, -22, 12, 190, 350, false, 0x214f53).setStrokeStyle(2, 0x102d31);
    const satchel = this.add.rectangle(11, 5, 8, 12, 0xe2ad58).setStrokeStyle(1, 0x644127);
    return this.add.container(0, 0, [shadow, coat, head, hood, satchel]).setDepth(12);
  }
}
