import * as Phaser from "phaser";
import type { WildlifeSpeciesId, WildlifeState } from "../../world";

export const WILDLIFE_SILHOUETTE_BY_SPECIES = {
  terrace_frog: "squat-frog-eyes-legs",
  lampmoth: "angular-two-wing-moth",
  terrace_finch: "round-bird-beak-tail",
  reedwake_heron: "long-legged-necked-heron",
  dragonfly: "four-wing-segmented-dragonfly",
  mudskipper: "fin-footed-mudskipper",
  glassbeetle: "six-legged-split-shell-beetle",
  dew_gecko: "long-tail-four-foot-gecko",
  glowmoth: "halo-four-lobed-moth",
} as const satisfies Readonly<Record<WildlifeSpeciesId, string>>;

function frog(scene: Phaser.Scene, color: number): Phaser.GameObjects.GameObject[] {
  return [
    scene.add.ellipse(0, 7, 23, 7, 0x071a19, 0.28),
    scene.add.ellipse(-9, 2, 12, 7, color),
    scene.add.ellipse(9, 2, 12, 7, color),
    scene.add.ellipse(0, -1, 19, 13, color),
    scene.add.circle(-5, -7, 4, color).setStrokeStyle(1, 0x18312d),
    scene.add.circle(5, -7, 4, color).setStrokeStyle(1, 0x18312d),
    scene.add.circle(-5, -8, 1.5, 0x0d1918),
    scene.add.circle(5, -8, 1.5, 0x0d1918),
  ];
}

function lampmoth(scene: Phaser.Scene, color: number): Phaser.GameObjects.GameObject[] {
  return [
    scene.add.ellipse(-7, 0, 13, 8, color, 0.86).setRotation(-0.45),
    scene.add.ellipse(7, 0, 13, 8, color, 0.86).setRotation(0.45),
    scene.add.rectangle(0, 1, 3, 12, 0x483e31),
    scene.add.line(0, -5, -1, 0, -6, -7, color),
    scene.add.line(0, -5, 1, 0, 6, -7, color),
  ];
}

function finch(scene: Phaser.Scene, color: number): Phaser.GameObjects.GameObject[] {
  return [
    scene.add.ellipse(0, 8, 19, 5, 0x071a19, 0.25),
    scene.add.ellipse(-1, 0, 15, 13, color),
    scene.add.ellipse(-3, 1, 8, 6, 0x3f6b64),
    scene.add.circle(6, -5, 5, color),
    scene.add.triangle(13, -5, -4, -2, 4, 0, -4, 2, 0xe4ad54),
    scene.add.triangle(-10, 2, 0, -3, 0, 3, -10, 6, 0x365651),
    scene.add.line(0, 7, -2, 0, -3, 5, 0x4d372b),
    scene.add.line(3, 7, 2, 0, 5, 5, 0x4d372b),
  ];
}

function heron(scene: Phaser.Scene, color: number): Phaser.GameObjects.GameObject[] {
  return [
    scene.add.ellipse(0, 15, 18, 5, 0x071a19, 0.25),
    scene.add.line(-4, 13, 0, -13, 0, 12, 0xb88d53).setLineWidth(2),
    scene.add.line(4, 13, 0, -13, 0, 12, 0xb88d53).setLineWidth(2),
    scene.add.ellipse(-1, -1, 13, 21, color),
    scene.add.rectangle(4, -14, 5, 21, color).setRotation(0.3),
    scene.add.circle(8, -24, 5, color),
    scene.add.triangle(17, -23, -6, -2, 6, 0, -6, 2, 0xe6b95f),
  ];
}

function dragonfly(scene: Phaser.Scene, color: number): Phaser.GameObjects.GameObject[] {
  return [
    scene.add.ellipse(-7, -3, 15, 5, 0xcff6e8, 0.6).setRotation(-0.45),
    scene.add.ellipse(7, -3, 15, 5, 0xcff6e8, 0.6).setRotation(0.45),
    scene.add.ellipse(-6, 4, 13, 4, 0xaee7dc, 0.5).setRotation(0.35),
    scene.add.ellipse(6, 4, 13, 4, 0xaee7dc, 0.5).setRotation(-0.35),
    scene.add.rectangle(0, 2, 3, 18, color),
    scene.add.circle(0, -8, 3, 0x245b59),
  ];
}

function mudskipper(scene: Phaser.Scene, color: number): Phaser.GameObjects.GameObject[] {
  return [
    scene.add.ellipse(0, 7, 28, 6, 0x071a19, 0.25),
    scene.add.ellipse(0, 0, 25, 10, color),
    scene.add.triangle(0, -7, -7, 7, 0, -7, 7, 7, 0x446f68),
    scene.add.triangle(-3, 8, -3, -2, 7, 1, -1, 7, color),
    scene.add.triangle(7, 8, -3, -2, 7, 1, -1, 7, color),
    scene.add.circle(7, -6, 3.5, color),
    scene.add.circle(7, -7, 1.2, 0x0c1817),
  ];
}

function beetle(scene: Phaser.Scene, color: number): Phaser.GameObjects.GameObject[] {
  const legs = [-5, 0, 5].flatMap((y) => [
    scene.add.line(0, y, -4, 0, -11, y - 2, 0x293c38).setLineWidth(1.5),
    scene.add.line(0, y, 4, 0, 11, y - 2, 0x293c38).setLineWidth(1.5),
  ]);
  return [
    ...legs,
    scene.add.ellipse(0, 0, 14, 17, color, 0.88).setStrokeStyle(1, 0xd2f4df),
    scene.add.line(0, 0, 0, -7, 0, 8, 0x31534e).setLineWidth(1),
    scene.add.circle(0, -8, 4, 0x355c55),
  ];
}

function gecko(scene: Phaser.Scene, color: number): Phaser.GameObjects.GameObject[] {
  return [
    scene.add.ellipse(-1, 0, 20, 7, color),
    scene.add.circle(9, -1, 5, color),
    scene.add.arc(-12, 2, 10, 140, 330, false, color).setStrokeStyle(4, color),
    scene.add.line(-4, -1, -2, 0, -8, -8, color).setLineWidth(3),
    scene.add.line(3, -1, 2, 0, 8, -8, color).setLineWidth(3),
    scene.add.line(-4, 2, -2, 0, -8, 8, color).setLineWidth(3),
    scene.add.line(3, 2, 2, 0, 8, 8, color).setLineWidth(3),
  ];
}

function glowmoth(scene: Phaser.Scene, color: number): Phaser.GameObjects.GameObject[] {
  return [
    scene.add.circle(0, 0, 15, color, 0.12),
    scene.add.circle(-6, -4, 7, color, 0.68),
    scene.add.circle(6, -4, 7, color, 0.68),
    scene.add.circle(-5, 5, 5, color, 0.54),
    scene.add.circle(5, 5, 5, color, 0.54),
    scene.add.ellipse(0, 1, 3, 13, 0x4b4632),
  ];
}

export function createWildlifeActor(
  scene: Phaser.Scene,
  state: WildlifeState,
): Phaser.GameObjects.Container {
  let objects: Phaser.GameObjects.GameObject[];
  switch (state.speciesId) {
    case "terrace_frog":
      objects = frog(scene, state.color);
      break;
    case "lampmoth":
      objects = lampmoth(scene, state.color);
      break;
    case "terrace_finch":
      objects = finch(scene, state.color);
      break;
    case "reedwake_heron":
      objects = heron(scene, state.color);
      break;
    case "dragonfly":
      objects = dragonfly(scene, state.color);
      break;
    case "mudskipper":
      objects = mudskipper(scene, state.color);
      break;
    case "glassbeetle":
      objects = beetle(scene, state.color);
      break;
    case "dew_gecko":
      objects = gecko(scene, state.color);
      break;
    case "glowmoth":
      objects = glowmoth(scene, state.color);
      break;
  }
  return scene.add.container(state.x, state.y, objects).setDepth(9);
}
