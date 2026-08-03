import * as Phaser from "phaser";
import { movePlayer } from "../../domain/gameRules";
import { gameEvents, type Facing, type FishingWorldState, type PlayerPosition } from "../events";

const WORLD_WIDTH = 1_280;
const WORLD_HEIGHT = 896;
const TILE = 32;
const PLAYER_SPEED = 190;
const FISHING_EDGE = { x: 952, y: 590, radius: 92 } as const;

export class TerraceScene extends Phaser.Scene {
  private player!: Phaser.GameObjects.Container;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private keys!: Record<"up" | "down" | "left" | "right", Phaser.Input.Keyboard.Key>;
  private facing: Facing = "down";
  private lastEmittedPosition = "";
  private interactKey?: Phaser.Input.Keyboard.Key;
  private fishingActive = false;
  private fishingEdgeActive = false;
  private dockPrompt!: Phaser.GameObjects.Text;
  private fishingGraphics!: Phaser.GameObjects.Graphics;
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

  constructor(private readonly initialPosition: PlayerPosition) {
    super("terrace");
  }

  create() {
    this.cameras.main.setBackgroundColor("#102925");
    this.cameras.main.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    this.drawTerrace();

    const start = this.initialPosition;
    this.facing = start.facing;
    this.player = this.createPlayer(start.x, start.y);
    this.syncPlayerPositionAttribute();
    this.cameras.main.startFollow(this.player, true, 0.08, 0.08);
    this.cameras.main.setZoom(1.15);
    this.fishingGraphics = this.add.graphics().setDepth(7);
    this.dockPrompt = this.add
      .text(FISHING_EDGE.x, FISHING_EDGE.y - 62, "E  LISTEN TO THE WATER", {
        color: "#fff4d9",
        backgroundColor: "#173f3b",
        fontFamily: "ui-monospace, monospace",
        fontSize: "13px",
        padding: { x: 10, y: 7 },
      })
      .setOrigin(0.5)
      .setDepth(20)
      .setVisible(false);
    gameEvents.on("fishingWorldState", this.onFishingWorldState);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      gameEvents.off("fishingWorldState", this.onFishingWorldState);
    });

    if (!this.input.keyboard) return;
    this.cursors = this.input.keyboard.createCursorKeys();
    this.keys = this.input.keyboard.addKeys({
      up: Phaser.Input.Keyboard.KeyCodes.W,
      down: Phaser.Input.Keyboard.KeyCodes.S,
      left: Phaser.Input.Keyboard.KeyCodes.A,
      right: Phaser.Input.Keyboard.KeyCodes.D,
    }) as typeof this.keys;
    this.interactKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.E);
  }

  update(_time: number, delta: number) {
    if (!this.player || !this.keys || !this.cursors) return;

    this.updateFishingEdge();
    if (this.fishingActive) return;

    const left = this.cursors.left.isDown || this.keys.left.isDown;
    const right = this.cursors.right.isDown || this.keys.right.isDown;
    const up = this.cursors.up.isDown || this.keys.up.isDown;
    const down = this.cursors.down.isDown || this.keys.down.isDown;
    const horizontal = Number(right) - Number(left);
    const vertical = Number(down) - Number(up);
    if (horizontal === 0 && vertical === 0) return;

    const next = movePlayer(
      { x: this.player.x, y: this.player.y, facing: this.facing },
      { horizontal, vertical },
      PLAYER_SPEED * (delta / 1_000),
    );
    this.player.setPosition(next.x, next.y);
    this.facing = next.facing;

    if (horizontal !== 0) this.player.setScale(horizontal < 0 ? -1 : 1, 1);
    this.emitPosition();
  }

  private updateFishingEdge() {
    const distance = Phaser.Math.Distance.Between(
      this.player.x,
      this.player.y,
      FISHING_EDGE.x,
      FISHING_EDGE.y,
    );
    const inRange = distance <= FISHING_EDGE.radius;
    if (inRange !== this.fishingEdgeActive) {
      this.fishingEdgeActive = inRange;
      this.dockPrompt.setVisible(inRange && !this.fishingActive);
      gameEvents.emit("fishingEdgeChanged", { inRange });
    }
    if (
      inRange &&
      !this.fishingActive &&
      this.interactKey &&
      Phaser.Input.Keyboard.JustDown(this.interactKey)
    ) {
      gameEvents.emit("fishingRequested", undefined);
    }
  }

  private drawFishingWater() {
    if (!this.fishingGraphics) return;
    this.fishingGraphics.clear();
    this.dockPrompt?.setVisible(this.fishingEdgeActive && !this.fishingActive);
    if (!this.fishingWorldState.active) return;

    const rangeOffset =
      this.fishingWorldState.castRange === "near"
        ? 46
        : this.fishingWorldState.castRange === "far"
          ? 170
          : 108;
    const targetX = FISHING_EDGE.x + rangeOffset;
    const targetY = 690;
    this.fishingGraphics.lineStyle(3, 0xf5d07c, 0.92);
    this.fishingGraphics.beginPath();
    this.fishingGraphics.moveTo(FISHING_EDGE.x, FISHING_EDGE.y - 8);
    this.fishingGraphics.lineTo(targetX, targetY);
    this.fishingGraphics.strokePath();

    const harmonyScale = 1 + this.fishingWorldState.harmony / 140;
    this.fishingGraphics.lineStyle(4, 0x7fe0d5, 0.85);
    this.fishingGraphics.strokeCircle(targetX, targetY, 18 * harmonyScale);
    this.fishingGraphics.lineStyle(2, 0xf18c78, 0.7);
    this.fishingGraphics.strokeCircle(targetX, targetY, 30 + this.fishingWorldState.fray / 5);
  }

  private emitPosition() {
    const position = {
      x: Math.round(this.player.x),
      y: Math.round(this.player.y),
      facing: this.facing,
    };
    const positionKey = `${position.x}:${position.y}:${position.facing}`;
    if (positionKey === this.lastEmittedPosition) return;

    this.lastEmittedPosition = positionKey;
    this.syncPlayerPositionAttribute();
    gameEvents.emit("playerPosition", position);
  }

  private syncPlayerPositionAttribute() {
    const gameContainer = this.game.canvas.parentElement;
    if (!gameContainer) return;

    gameContainer.dataset.playerX = String(Math.round(this.player.x));
    gameContainer.dataset.playerY = String(Math.round(this.player.y));
    gameContainer.dataset.playerFacing = this.facing;
  }

  private createPlayer(x: number, y: number) {
    const shadow = this.add.ellipse(0, 16, 26, 10, 0x0a1c1a, 0.45);
    const coat = this.add.rectangle(0, 0, 20, 30, 0xf07b63).setStrokeStyle(2, 0x642f38);
    const head = this.add.circle(0, -19, 10, 0xf5c99b).setStrokeStyle(2, 0x4d3432);
    const hood = this.add.arc(0, -22, 12, 190, 350, false, 0x214f53).setStrokeStyle(2, 0x102d31);
    const satchel = this.add.rectangle(11, 5, 8, 12, 0xe2ad58).setStrokeStyle(1, 0x644127);
    return this.add.container(x, y, [shadow, coat, head, hood, satchel]).setDepth(10);
  }

  private drawTerrace() {
    const graphics = this.add.graphics();
    graphics.fillStyle(0x315a4f);
    graphics.fillRoundedRect(32, 32, WORLD_WIDTH - 64, WORLD_HEIGHT - 64, 38);

    graphics.fillStyle(0x407060);
    for (let y = 64; y < WORLD_HEIGHT - 64; y += TILE) {
      for (let x = 64; x < WORLD_WIDTH - 64; x += TILE) {
        if ((x / TILE + y / TILE) % 5 === 0) graphics.fillCircle(x + 9, y + 12, 3);
      }
    }

    graphics.fillStyle(0x1f4a53);
    graphics.fillRoundedRect(64, 608, 1_152, 224, 54);
    graphics.fillStyle(0x2c6971, 0.65);
    for (let x = 96; x < 1_200; x += 72) graphics.fillEllipse(x, 672 + (x % 3) * 28, 46, 11);

    graphics.fillStyle(0x9b7652);
    graphics.fillRoundedRect(832, 512, 240, 64, 10);
    graphics.fillRect(928, 544, 48, 160);

    graphics.fillStyle(0x6a4d3f);
    graphics.fillRoundedRect(128, 112, 240, 176, 20);
    graphics.fillStyle(0xd8a95f);
    graphics.fillTriangle(112, 128, 384, 128, 248, 48);
    graphics.fillStyle(0x25464a);
    graphics.fillRoundedRect(224, 208, 56, 80, 8);

    graphics.fillStyle(0x6a4a36);
    for (let row = 0; row < 3; row += 1) {
      for (let col = 0; col < 4; col += 1) {
        graphics.fillRoundedRect(496 + col * 68, 304 + row * 60, 56, 48, 8);
      }
    }

    graphics.lineStyle(3, 0xe7c873, 0.75);
    graphics.strokeCircle(1_056, 176, 56);
    graphics.lineBetween(1_056, 104, 1_056, 248);
    graphics.lineBetween(984, 176, 1_128, 176);

    this.add.text(112, 316, "CABIN", {
      color: "#f1ddb1",
      fontFamily: "ui-monospace, monospace",
      fontSize: "14px",
      letterSpacing: 3,
    });
    this.add.text(500, 500, "GARDEN BEDS", {
      color: "#f1ddb1",
      fontFamily: "ui-monospace, monospace",
      fontSize: "14px",
      letterSpacing: 3,
    });
    this.add.text(986, 260, "MOSS-LIGHT", {
      color: "#f1ddb1",
      fontFamily: "ui-monospace, monospace",
      fontSize: "14px",
      letterSpacing: 2,
    });
  }
}
