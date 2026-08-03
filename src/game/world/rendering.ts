import * as Phaser from "phaser";
import {
  getCollisionVisualKind,
  type AreaDefinition,
  type CollisionShape,
  type CollisionVisualKind,
  type PropDefinition,
} from "../../world";

export type AreaVisuals = {
  readonly objects: readonly Phaser.GameObjects.GameObject[];
  destroy: () => void;
};

function drawWaterShape(graphics: Phaser.GameObjects.Graphics, shape: CollisionShape) {
  if (shape.kind === "rect") {
    graphics.fillRoundedRect(shape.x, shape.y, shape.width, shape.height, 24);
  } else {
    graphics.fillCircle(shape.x, shape.y, shape.radius);
  }
}

export type DestroyableAreaObject = { destroy: () => void };

export function createAreaResourceLifecycle(
  objects: readonly DestroyableAreaObject[],
  killTweens: (targets: readonly DestroyableAreaObject[]) => void,
): { readonly destroy: () => void } {
  let destroyed = false;
  return {
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      killTweens(objects);
      for (const object of objects) object.destroy();
    },
  };
}

function drawCollisionShape(
  graphics: Phaser.GameObjects.Graphics,
  shape: CollisionShape,
  color: number,
  alpha = 1,
) {
  graphics.fillStyle(color, alpha);
  if (shape.kind === "circle") graphics.fillCircle(shape.x, shape.y, shape.radius);
  else graphics.fillRoundedRect(shape.x, shape.y, shape.width, shape.height, 8);
}

function drawCollisionVisual(
  graphics: Phaser.GameObjects.Graphics,
  shape: CollisionShape,
  kind: CollisionVisualKind,
  area: AreaDefinition,
) {
  switch (kind) {
    case "water":
      drawWaterShape(graphics.fillStyle(area.palette.water, 0.96), shape);
      return;
    case "structure":
      drawCollisionShape(graphics, shape, area.palette.structure, 0.92);
      return;
    case "tree":
      drawCollisionShape(graphics, shape, 0x365c45, 0.82);
      return;
    case "garden":
      drawCollisionShape(graphics, shape, 0x6a4a36, 0.94);
      return;
    case "island":
      drawCollisionShape(graphics, shape, 0x786647, 1);
      graphics.lineStyle(5, 0x789265, 0.9);
      if (shape.kind === "circle") graphics.strokeCircle(shape.x, shape.y, shape.radius - 3);
      return;
    case "glass-wall":
      drawCollisionShape(graphics, shape, area.palette.structure, 0.96);
      if (shape.kind === "rect") {
        graphics
          .fillStyle(area.palette.waterAccent, 0.38)
          .fillRect(shape.x + 7, shape.y + 4, Math.max(3, shape.width - 14), shape.height - 8);
      }
      return;
    case "planter":
      drawCollisionShape(graphics, shape, 0xb49062, 1);
      if (shape.kind === "rect") {
        graphics
          .fillStyle(0x4d6045, 0.95)
          .fillRoundedRect(shape.x + 7, shape.y + 7, shape.width - 14, shape.height - 14, 5);
      }
  }
}

function drawSiltglassRooms(
  scene: Phaser.Scene,
  ground: Phaser.GameObjects.Graphics,
): readonly Phaser.GameObjects.Text[] {
  ground.fillStyle(0x5f8777, 0.28).fillRoundedRect(80, 72, 330, 776, 22);
  ground.fillStyle(0x82aaa0, 0.22).fillRect(434, 72, 436, 776);
  ground.fillStyle(0x8b7d62, 0.25).fillRoundedRect(894, 72, 306, 776, 22);
  const rooms = [
    { x: 245, text: "COOL FERN GALLERY" },
    { x: 652, text: "CONDENSATION HALL" },
    { x: 1_047, text: "WARM HANGING GARDEN" },
  ];
  return rooms.map((room) =>
    scene.add
      .text(room.x, 102, room.text, {
        color: "#e8f1d5",
        backgroundColor: "#183833aa",
        fontFamily: "ui-monospace, monospace",
        fontSize: "10px",
        padding: { x: 6, y: 4 },
      })
      .setOrigin(0.5)
      .setDepth(5),
  );
}

function drawReeds(graphics: Phaser.GameObjects.Graphics, prop: PropDefinition, color: number) {
  const width = prop.width ?? 120;
  graphics.lineStyle(3, color, 0.92);
  for (let offset = -width / 2; offset <= width / 2; offset += 14) {
    const height = 24 + (Math.abs(offset * 7) % 24);
    graphics.lineBetween(prop.x + offset, prop.y, prop.x + offset + 3, prop.y - height);
  }
}

function drawProp(
  graphics: Phaser.GameObjects.Graphics,
  prop: PropDefinition,
  area: AreaDefinition,
) {
  const accent = prop.accent ?? area.palette.highlight;
  switch (prop.kind) {
    case "cabin":
      graphics
        .fillStyle(area.palette.structure)
        .fillRoundedRect(
          prop.x - (prop.width ?? 240) / 2,
          prop.y - (prop.height ?? 176) / 2,
          prop.width ?? 240,
          prop.height ?? 176,
          18,
        );
      graphics
        .fillStyle(accent)
        .fillTriangle(prop.x - 140, prop.y - 70, prop.x + 140, prop.y - 70, prop.x, prop.y - 150);
      graphics.fillStyle(0x25464a).fillRoundedRect(prop.x - 28, prop.y + 14, 56, 74, 7);
      return;
    case "garden":
      graphics
        .fillStyle(0x6a4a36)
        .fillRoundedRect(
          prop.x - (prop.width ?? 100) / 2,
          prop.y - (prop.height ?? 70) / 2,
          prop.width ?? 100,
          prop.height ?? 70,
          9,
        );
      graphics.lineStyle(2, 0xb58b58, 0.5);
      for (let offset = -28; offset <= 28; offset += 18)
        graphics.lineBetween(prop.x + offset, prop.y - 28, prop.x + offset, prop.y + 28);
      return;
    case "tree":
      graphics.fillStyle(0x654a35).fillRoundedRect(prop.x - 9, prop.y - 8, 18, 58, 8);
      graphics.fillStyle(accent).fillCircle(prop.x, prop.y - 30, 42);
      graphics.fillCircle(prop.x - 28, prop.y - 16, 28).fillCircle(prop.x + 28, prop.y - 14, 30);
      return;
    case "fern":
      graphics.lineStyle(3, accent, 0.9);
      for (let offset = -(prop.width ?? 100) / 2; offset <= (prop.width ?? 100) / 2; offset += 20) {
        graphics.lineBetween(prop.x + offset, prop.y, prop.x + offset - 12, prop.y - 32);
        graphics.lineBetween(prop.x + offset, prop.y, prop.x + offset + 14, prop.y - 26);
      }
      return;
    case "flower":
      for (let offset = -(prop.width ?? 80) / 2; offset <= (prop.width ?? 80) / 2; offset += 18) {
        graphics.fillStyle(0x5c815d).fillRect(prop.x + offset, prop.y - 15, 2, 18);
        graphics
          .fillStyle(accent)
          .fillCircle(prop.x + offset, prop.y - 18 - (Math.abs(offset) % 8), 5);
      }
      return;
    case "rock":
      graphics.fillStyle(accent).fillEllipse(prop.x, prop.y, prop.width ?? 80, prop.height ?? 54);
      graphics
        .lineStyle(2, 0xffffff, 0.12)
        .strokeEllipse(prop.x - 8, prop.y - 8, (prop.width ?? 80) * 0.55, 12);
      return;
    case "reed":
      drawReeds(graphics, prop, accent);
      return;
    case "beacon":
      graphics.lineStyle(5, accent, 0.85).strokeCircle(prop.x, prop.y, 54);
      graphics
        .lineStyle(3, accent, 0.55)
        .lineBetween(prop.x, prop.y - 72, prop.x, prop.y + 72)
        .lineBetween(prop.x - 72, prop.y, prop.x + 72, prop.y);
      graphics.fillStyle(0x153c3a).fillCircle(prop.x, prop.y, 16);
      return;
    case "boardwalk": {
      const width = prop.width ?? 100;
      const height = prop.height ?? 64;
      graphics
        .fillStyle(area.palette.path)
        .fillRoundedRect(prop.x - width / 2, prop.y - height / 2, width, height, 8);
      graphics.lineStyle(2, 0x604936, 0.5);
      if (width >= height) {
        for (let offset = -width / 2 + 14; offset < width / 2; offset += 22)
          graphics.lineBetween(
            prop.x + offset,
            prop.y - height / 2,
            prop.x + offset,
            prop.y + height / 2,
          );
      } else {
        for (let offset = -height / 2 + 14; offset < height / 2; offset += 22)
          graphics.lineBetween(
            prop.x - width / 2,
            prop.y + offset,
            prop.x + width / 2,
            prop.y + offset,
          );
      }
      return;
    }
    case "glasshouse":
      graphics
        .fillStyle(0x8fd7ca, 0.07)
        .fillRoundedRect(
          prop.x - (prop.width ?? 1_000) / 2,
          prop.y - (prop.height ?? 700) / 2,
          prop.width ?? 1_000,
          prop.height ?? 700,
          30,
        );
      graphics
        .lineStyle(5, area.palette.structure, 0.7)
        .strokeRoundedRect(
          prop.x - (prop.width ?? 1_000) / 2,
          prop.y - (prop.height ?? 700) / 2,
          prop.width ?? 1_000,
          prop.height ?? 700,
          30,
        );
      for (let x = prop.x - 420; x <= prop.x + 420; x += 140)
        graphics.lineBetween(x, prop.y - 350, x, prop.y + 350);
      return;
    case "pool":
      graphics
        .fillStyle(area.palette.water, 0.95)
        .fillEllipse(prop.x, prop.y, prop.width ?? 240, prop.height ?? 160);
      graphics
        .lineStyle(4, area.palette.waterAccent, 0.55)
        .strokeEllipse(prop.x, prop.y, (prop.width ?? 240) * 0.72, (prop.height ?? 160) * 0.55);
      return;
    case "wayfinder":
      graphics
        .fillStyle(area.palette.structure)
        .fillRoundedRect(prop.x - 7, prop.y - 42, 14, 74, 5);
      graphics
        .fillStyle(accent)
        .fillTriangle(prop.x - 24, prop.y - 34, prop.x + 26, prop.y - 34, prop.x + 26, prop.y - 12);
      graphics.fillStyle(0x12312e).fillCircle(prop.x, prop.y - 23, 5);
      return;
  }
}

export function buildAreaVisuals(
  scene: Phaser.Scene,
  area: AreaDefinition,
  reducedMotion: boolean,
): AreaVisuals {
  const ground = scene.add.graphics().setDepth(0);
  const low = scene.add.graphics().setDepth(4);
  const canopy = scene.add.graphics().setDepth(14);
  ground
    .fillStyle(area.palette.ground)
    .fillRoundedRect(32, 32, area.width - 64, area.height - 64, 38);
  ground.fillStyle(area.palette.groundAccent, 0.42);
  for (let y = 72; y < area.height - 48; y += 48) {
    for (let x = 72; x < area.width - 48; x += 48) {
      if (((x / 24) * 7 + (y / 24) * 11) % 9 === 0) ground.fillCircle(x, y, 3);
    }
  }
  const roomLabels = area.id === "siltglass_conservatory" ? drawSiltglassRooms(scene, ground) : [];
  for (const collision of area.collisions) {
    const kind = getCollisionVisualKind(collision.id);
    if (kind) drawCollisionVisual(ground, collision, kind, area);
  }
  for (const prop of area.props) {
    drawProp(prop.depth === "canopy" ? canopy : prop.depth === "ground" ? ground : low, prop, area);
  }
  const accents: Phaser.GameObjects.Arc[] = [];
  const accentCount = reducedMotion ? 4 : 18;
  for (let index = 0; index < accentCount; index += 1) {
    const x = 80 + ((index * 173) % Math.max(1, area.width - 160));
    const y = 90 + ((index * 97) % Math.max(1, area.height - 180));
    const accent = scene.add
      .circle(x, y, 2 + (index % 3), area.palette.highlight, 0.22)
      .setDepth(2);
    accents.push(accent);
    if (!reducedMotion) {
      scene.tweens.add({
        targets: accent,
        y: y - 18,
        alpha: 0.04,
        duration: 2_400 + index * 70,
        yoyo: true,
        repeat: -1,
      });
    }
  }
  const objects: Phaser.GameObjects.GameObject[] = [ground, low, canopy, ...roomLabels, ...accents];
  const lifecycle = createAreaResourceLifecycle(objects, (targets) =>
    scene.tweens.killTweensOf(targets),
  );
  return {
    objects,
    destroy: lifecycle.destroy,
  };
}
