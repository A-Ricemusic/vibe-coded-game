export const CAST_RANGES = ["near", "mid", "far"] as const;
export type CastRange = (typeof CAST_RANGES)[number];

export const INVITATION_LABELS = {
  still: { label: "Still", description: "Let the lure breathe." },
  twitch: { label: "Twitch", description: "Send one bright knock." },
  drift: { label: "Drift", description: "Follow the soft current." },
  skim: { label: "Skim", description: "Brush the water's skin." },
} as const;

export function cycleChoice<T>(choices: readonly T[], current: T, direction: -1 | 1): T {
  const currentIndex = choices.indexOf(current);
  const nextIndex = (currentIndex + direction + choices.length) % choices.length;
  return choices[nextIndex] ?? current;
}

export function clampPercent(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)));
}
