import * as Phaser from "phaser";
import { gameEvents, type Facing, type PlayerPosition } from "../events";

const WORLD_WIDTH = 1_280;
const WORLD_HEIGHT = 896;
const TILE = 32;
const PLAYER_SPEED = 190;

export class TerraceScene extends Phaser.Scene {
  private player!: Phaser.GameObjects.Container;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private keys!: Record<"up" | "down" | "left" | "right", Phaser.Input.Keyboard.Key>;
  private facing: Facing = "down";
  private lastEmittedTile = "";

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

    if (!this.input.keyboard) return;
    this.cursors = this.input.keyboard.createCursorKeys();
    this.keys = this.input.keyboard.addKeys({
      up: Phaser.Input.Keyboard.KeyCodes.W,
      down: Phaser.Input.Keyboard.KeyCodes.S,
      left: Phaser.Input.Keyboard.KeyCodes.A,
      right: Phaser.Input.Keyboard.KeyCodes.D,
    }) as typeof this.keys;
  }

  update(_time: number, delta: number) {
    if (!this.player || !this.keys || !this.cursors) return;

    const left = this.cursors.left.isDown || this.keys.left.isDown;
    const right = this.cursors.right.isDown || this.keys.right.isDown;
    const up = this.cursors.up.isDown || this.keys.up.isDown;
    const down = this.cursors.down.isDown || this.keys.down.isDown;
    const direction = new Phaser.Math.Vector2(
      Number(right) - Number(left),
      Number(down) - Number(up),
    );

    if (direction.lengthSq() === 0) return;
    direction.normalize().scale(PLAYER_SPEED * (delta / 1_000));

    this.player.x = Phaser.Math.Clamp(this.player.x + direction.x, 48, WORLD_WIDTH - 48);
    this.player.y = Phaser.Math.Clamp(this.player.y + direction.y, 72, WORLD_HEIGHT - 48);

    if (Math.abs(direction.x) > Math.abs(direction.y)) {
      this.facing = direction.x < 0 ? "left" : "right";
    } else {
      this.facing = direction.y < 0 ? "up" : "down";
    }

    this.player.setScale(direction.x < 0 ? -1 : 1, 1);
    this.emitPositionByTile();
  }

  private emitPositionByTile() {
    const tileKey = `${Math.round(this.player.x / TILE)}:${Math.round(this.player.y / TILE)}`;
    if (tileKey === this.lastEmittedTile) return;

    this.lastEmittedTile = tileKey;
    const position = {
      x: Math.round(this.player.x),
      y: Math.round(this.player.y),
      facing: this.facing,
    };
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
