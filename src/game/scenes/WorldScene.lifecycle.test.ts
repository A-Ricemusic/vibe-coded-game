// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from "vitest";

type HarnessTimer = {
  readonly fire: () => void;
  readonly remove: (dispatchCallback?: boolean) => void;
  removed: boolean;
};

type HarnessObject = {
  x: number;
  y: number;
  destroyCount: number;
  readonly setPosition: (x: number, y: number) => HarnessObject;
};

const phaserHarness = vi.hoisted(() => ({
  objects: [] as Array<{ destroyCount: number; kind: string; childCount: number }>,
  timers: [] as HarnessTimer[],
  tweenTargetsKilled: 0,
  fadeOuts: 0,
  fadeIns: 0,
}));

vi.mock("phaser", () => {
  class FakeObject {
    x = 0;
    y = 0;
    rotation = 0;
    scaleY = 1;
    destroyCount = 0;
    readonly childCount: number;
    private readonly children: readonly FakeObject[];

    constructor(
      readonly kind: string,
      x = 0,
      y = 0,
      children: readonly FakeObject[] = [],
    ) {
      this.x = x;
      this.y = y;
      this.children = children;
      this.childCount = children.length;
      phaserHarness.objects.push(this);
    }

    destroy() {
      if (this.destroyCount > 0) return;
      this.destroyCount += 1;
      for (const child of this.children) child.destroy();
    }

    setPosition(x: number, y: number) {
      this.x = x;
      this.y = y;
      return this;
    }

    setDepth() {
      return this;
    }
    setOrigin() {
      return this;
    }
    setVisible() {
      return this;
    }
    setText() {
      return this;
    }
    setScrollFactor() {
      return this;
    }
    setScale() {
      return this;
    }
    setStrokeStyle() {
      return this;
    }
    setRotation() {
      return this;
    }
    setLineWidth() {
      return this;
    }
    clear() {
      return this;
    }
    fillStyle() {
      return this;
    }
    fillRoundedRect() {
      return this;
    }
    fillCircle() {
      return this;
    }
    fillTriangle() {
      return this;
    }
    fillEllipse() {
      return this;
    }
    fillRect() {
      return this;
    }
    lineStyle() {
      return this;
    }
    lineBetween() {
      return this;
    }
    strokeCircle() {
      return this;
    }
    strokeEllipse() {
      return this;
    }
    strokeRoundedRect() {
      return this;
    }
  }

  const makeObject = (kind: string, x = 0, y = 0) => new FakeObject(kind, x, y);
  class Scene {
    readonly add = {
      graphics: () => makeObject("graphics"),
      text: (x: number, y: number) => makeObject("text", x, y),
      circle: (x: number, y: number) => makeObject("circle", x, y),
      ellipse: (x: number, y: number) => makeObject("ellipse", x, y),
      rectangle: (x: number, y: number) => makeObject("rectangle", x, y),
      arc: (x: number, y: number) => makeObject("arc", x, y),
      line: (x: number, y: number) => makeObject("line", x, y),
      triangle: (x: number, y: number) => makeObject("triangle", x, y),
      container: (x: number, y: number, children: readonly FakeObject[] = []) =>
        new FakeObject("container", x, y, children),
    };
    readonly cameras = {
      main: {
        worldView: { left: 0, right: 960, top: 0, bottom: 640 },
        setBackgroundColor: () => undefined,
        setBounds: () => undefined,
        startFollow: () => undefined,
        setZoom: () => undefined,
        fadeOut: () => {
          phaserHarness.fadeOuts += 1;
        },
        fadeIn: () => {
          phaserHarness.fadeIns += 1;
        },
      },
    };
    readonly tweens = {
      add: () => undefined,
      killTweensOf: (targets: readonly unknown[]) => {
        phaserHarness.tweenTargetsKilled += targets.length;
      },
    };
    readonly time = {
      delayedCall: (_delay: number, callback: () => void) => {
        const timer: HarnessTimer = {
          removed: false,
          fire: () => {
            if (!timer.removed) callback();
          },
          remove: () => {
            timer.removed = true;
          },
        };
        phaserHarness.timers.push(timer);
        return timer;
      },
    };
    readonly game = { canvas: { parentElement: document.createElement("div") } };
    readonly events = { once: () => undefined };

    constructor(readonly key = "") {}
  }

  return {
    Scene,
    Scenes: { Events: { SHUTDOWN: "shutdown" } },
    Input: {
      Keyboard: {
        JustDown: () => false,
        KeyCodes: { W: 87, A: 65, S: 83, D: 68, E: 69, M: 77 },
      },
    },
    Geom: {
      Rectangle: class Rectangle {
        constructor(
          readonly x = 0,
          readonly y = 0,
          readonly width = 0,
          readonly height = 0,
        ) {}

        static Overlaps() {
          return true;
        }
      },
    },
  };
});

import { gameEvents } from "../events";
import { worldEvents } from "../world/worldEvents";
import { WorldScene } from "./WorldScene";

type SceneLifecycleHarness = {
  player: HarnessObject;
  prompt: HarnessObject;
  areaTitle: HarnessObject;
  fishingGraphics: HarnessObject;
  readonly add: { readonly container: (x: number, y: number) => HarnessObject };
  bindEvents: () => void;
  shutdownWorld: () => void;
  rebuildArea: (position?: {
    readonly x: number;
    readonly y: number;
    readonly facing: "down";
  }) => void;
  transitionToArea: (areaId: "mosslight_terrace" | "reedwake_crossing", spawnId: string) => void;
};

function createHarnessScene(): SceneLifecycleHarness {
  const scene = new WorldScene({
    initialAreaId: "mosslight_terrace",
    initialPosition: { x: 450, y: 520, facing: "down" },
    day: 3,
    flags: [],
    reducedMotion: false,
  }) as unknown as SceneLifecycleHarness;
  scene.player = scene.add.container(450, 520);
  scene.prompt = scene.add.container(0, 0);
  scene.areaTitle = scene.add.container(0, 0);
  scene.fishingGraphics = scene.add.container(0, 0);
  return scene;
}

beforeEach(() => {
  phaserHarness.objects.length = 0;
  phaserHarness.timers.length = 0;
  phaserHarness.tweenTargetsKilled = 0;
  phaserHarness.fadeOuts = 0;
  phaserHarness.fadeIns = 0;
});

describe("WorldScene lifecycle harness", () => {
  it("binds and unbinds its actual event listeners on shutdown", () => {
    const scene = createHarnessScene();
    const worldBefore = worldEvents.listenerCount("travelResolved");
    const gameBefore = gameEvents.listenerCount("fishingWorldState");
    scene.bindEvents();
    expect(worldEvents.listenerCount("travelResolved")).toBe(worldBefore + 1);
    expect(gameEvents.listenerCount("fishingWorldState")).toBe(gameBefore + 1);
    scene.shutdownWorld();
    expect(worldEvents.listenerCount("travelResolved")).toBe(worldBefore);
    expect(gameEvents.listenerCount("fishingWorldState")).toBe(gameBefore);
  });

  it("destroys actual area generations and their tweens across repeated rebuilds", () => {
    const scene = createHarnessScene();
    const baseline = phaserHarness.objects.length;
    scene.rebuildArea({ x: 450, y: 520, facing: "down" });
    const firstGeneration = phaserHarness.objects.slice(baseline);
    expect(firstGeneration.length).toBeGreaterThan(20);
    expect(firstGeneration.some((object) => object.kind === "text")).toBe(true);
    expect(
      firstGeneration.some((object) => object.kind === "container" && object.childCount > 0),
    ).toBe(true);
    scene.rebuildArea({ x: 460, y: 520, facing: "down" });
    expect(firstGeneration.every((object) => object.destroyCount === 1)).toBe(true);
    expect(phaserHarness.tweenTargetsKilled).toBeGreaterThan(0);
    scene.shutdownWorld();
    expect(phaserHarness.objects.every((object) => object.destroyCount <= 1)).toBe(true);
  });

  it("cleans repeated delayed transitions without object or listener growth", () => {
    const scene = createHarnessScene();
    scene.bindEvents();
    const listenerCount = worldEvents.listenerCount("travelResolved");
    scene.rebuildArea({ x: 450, y: 520, facing: "down" });
    const initialAliveCount = phaserHarness.objects.filter(
      (object) => object.destroyCount === 0,
    ).length;
    scene.transitionToArea("reedwake_crossing", "reedwake_from_terrace");
    expect(phaserHarness.fadeOuts).toBe(1);
    phaserHarness.timers[0]?.fire();
    scene.transitionToArea("mosslight_terrace", "terrace_from_reedwake");
    phaserHarness.timers[1]?.fire();
    expect(phaserHarness.fadeIns).toBe(2);
    expect(phaserHarness.objects.filter((object) => object.destroyCount === 0)).toHaveLength(
      initialAliveCount,
    );
    expect(worldEvents.listenerCount("travelResolved")).toBe(listenerCount);
    scene.transitionToArea("reedwake_crossing", "reedwake_from_terrace");
    const pending = phaserHarness.timers[2];
    expect(pending?.removed).toBe(false);
    const objectCountBeforeShutdown = phaserHarness.objects.length;
    scene.shutdownWorld();
    expect(pending?.removed).toBe(true);
    pending?.fire();
    expect(phaserHarness.objects).toHaveLength(objectCountBeforeShutdown);
    expect(worldEvents.listenerCount("travelResolved")).toBe(listenerCount - 1);
  });
});
