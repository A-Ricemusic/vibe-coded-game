// @vitest-environment happy-dom

import { createElement } from "react";
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const phaserHarness = vi.hoisted(() => ({
  configs: [] as unknown[],
  destroyCalls: [] as boolean[],
}));

vi.mock("phaser", () => {
  class Scene {
    readonly key: string;

    constructor(key = "") {
      this.key = key;
    }
  }
  class Game {
    constructor(config: unknown) {
      phaserHarness.configs.push(config);
    }

    destroy(removeCanvas: boolean) {
      phaserHarness.destroyCalls.push(removeCanvas);
    }
  }
  return {
    AUTO: "auto",
    Game,
    Scene,
    Scale: { FIT: "fit", CENTER_BOTH: "center-both" },
    Scenes: { Events: { SHUTDOWN: "shutdown" } },
    Input: { Keyboard: {} },
    Geom: {
      Rectangle: class Rectangle {
        readonly marker = "rectangle";
      },
    },
  };
});

import { GameCanvas } from "./GameCanvas";
import { createWorldSceneOptions } from "./world/sceneOptions";

beforeEach(() => {
  phaserHarness.configs.length = 0;
  phaserHarness.destroyCalls.length = 0;
});

describe("GameCanvas world scene lifecycle options", () => {
  it("uses the canonical world defaults without losing the initial position", () => {
    const initialPosition = { x: 450, y: 520, facing: "up" as const };
    expect(createWorldSceneOptions({ initialPosition })).toEqual({
      initialPosition,
      initialAreaId: "mosslight_terrace",
      initialSpawnId: undefined,
      day: 1,
      flags: [],
      reducedMotion: false,
    });
  });

  it("preserves explicit scene configuration", () => {
    const options = createWorldSceneOptions({
      initialPosition: { x: 144, y: 480, facing: "right" },
      initialAreaId: "reedwake_crossing",
      initialSpawnId: "reedwake_from_terrace",
      day: 9,
      worldFlags: ["olo_intro"],
      reducedMotion: true,
    });
    expect(options).toMatchObject({
      initialAreaId: "reedwake_crossing",
      initialSpawnId: "reedwake_from_terrace",
      day: 9,
      flags: ["olo_intro"],
      reducedMotion: true,
    });
  });

  it("constructs and destroys the actual Phaser host with its WorldScene", () => {
    const rendered = render(
      createElement(GameCanvas, {
        initialPosition: { x: 450, y: 520, facing: "down" },
        initialAreaId: "mosslight_terrace",
      }),
    );
    expect(phaserHarness.configs).toHaveLength(1);
    const config = phaserHarness.configs[0] as {
      readonly parent?: HTMLElement;
      readonly scene?: readonly unknown[];
      readonly width?: number;
      readonly height?: number;
    };
    expect(config.parent).toBe(rendered.container.querySelector(".game-canvas"));
    expect(config.scene).toHaveLength(1);
    expect(config.scene?.[0]?.constructor.name).toBe("WorldScene");
    expect({ width: config.width, height: config.height }).toEqual({ width: 960, height: 640 });
    rendered.unmount();
    expect(phaserHarness.destroyCalls).toEqual([true]);
    expect(rendered.container.childElementCount).toBe(0);
  });
});
