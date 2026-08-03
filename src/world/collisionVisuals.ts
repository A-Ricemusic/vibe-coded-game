export type CollisionVisualKind =
  | "structure"
  | "water"
  | "tree"
  | "garden"
  | "island"
  | "glass-wall"
  | "planter";

export const COLLISION_VISUAL_KIND_BY_ID = {
  terrace_cabin: "structure",
  terrace_pond: "water",
  terrace_rill: "water",
  terrace_tree_west: "tree",
  terrace_tree_mid: "tree",
  terrace_garden_a: "garden",
  terrace_garden_b: "garden",
  terrace_garden_c: "garden",
  terrace_garden_d: "garden",
  reedwake_water_nw: "water",
  reedwake_water_ne: "water",
  reedwake_water_sw: "water",
  reedwake_water_branch_n: "water",
  reedwake_water_branch_s: "water",
  reedwake_island_mid: "island",
  reedwake_island_east: "island",
  siltglass_pool: "water",
  siltglass_left_wall_top: "glass-wall",
  siltglass_left_wall_bottom: "glass-wall",
  siltglass_right_wall_top: "glass-wall",
  siltglass_right_wall_bottom: "glass-wall",
  siltglass_planter_left: "planter",
  siltglass_planter_right: "planter",
} as const satisfies Readonly<Record<string, CollisionVisualKind>>;

export function getCollisionVisualKind(collisionId: string): CollisionVisualKind | undefined {
  return COLLISION_VISUAL_KIND_BY_ID[collisionId as keyof typeof COLLISION_VISUAL_KIND_BY_ID];
}
