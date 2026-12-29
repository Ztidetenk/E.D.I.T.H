import type { Mood } from "@edith/shared/mood";

/** Turns of a bone, in radians, for a model that looks at the viewer. `x` nods, `y` turns, `z` leans. */
export type Turn = readonly [x: number, y: number, z: number];

export interface Stance {
  /** Weights of the face, by the names that every VRM model has. */
  face: Partial<Record<"happy" | "angry" | "sad" | "relaxed" | "surprised", number>>;
  head: Turn;
  chest: Turn;
  leftArm: Turn;
  leftElbow: Turn;
  rightArm: Turn;
  rightElbow: Turn;
  /** How much she moves around while she waits, and how fast she breathes. */
  sway: number;
  breath: number;
  /** Seconds between blinks. */
  blink: number;
}

/** Standing easy, as in TACTICAL. */
export const PLAIN: Stance = {
  face: {},
  head: [0, 0, 0],
  chest: [0, 0, 0],
  leftArm: [0, 0.12, -1.26],
  leftElbow: [0, -0.3, 0],
  rightArm: [0, -0.12, 1.26],
  rightElbow: [0, 0.3, 0],
  sway: 0.7,
  breath: 1.3,
  blink: 4,
};

/** A hand on the hip: the upper arm turns around itself, so that the elbow bends towards the body. */
const HIP = { leftArm: [1.35, 0.35, -0.95], leftElbow: [0, -1.55, 0] } as const;

export const STANCE: Record<Mood, Stance> = {
  TSUNDERE: { ...PLAIN, ...HIP, face: { angry: 0.22 }, head: [0.02, -0.16, 0.05], chest: [0, -0.06, 0.02], sway: 1 },
  PROUD: { ...PLAIN, ...HIP, face: { relaxed: 0.5 }, head: [-0.09, 0.05, -0.03], chest: [-0.07, 0, 0], sway: 0.9, breath: 1.2 },
  ANNOYED: { ...PLAIN, ...HIP, face: { angry: 0.75 }, head: [0.05, 0.1, -0.07], chest: [0.02, 0.05, 0], sway: 1.3, breath: 2.2, blink: 5 },
  FLUSTERED: { ...PLAIN, face: { sad: 0.3, relaxed: 0.25 }, head: [0.09, 0.2, 0.09], chest: [0.05, 0.08, 0.02], sway: 1.5, breath: 2.4, blink: 1.6 },
  SEDUCTIVE: { ...PLAIN, face: { relaxed: 0.65 }, head: [0.02, 0.06, 0.09], chest: [0, 0.05, 0.02], sway: 0.8, breath: 0.9, blink: 5 },
};

/** How she stands in a mood, or without one. The operator's own model stays neutral where the others flirt. */
export function stanceOf(mood: Mood | null, own: boolean): Stance {
  return !mood || (own && mood === "SEDUCTIVE") ? PLAIN : STANCE[mood];
}

export type Mouth = Record<"aa" | "ih" | "ou" | "ee" | "oh", number>;

/** The mouth for a sound: round for dark ones, open in the middle, wide for bright ones. */
export function mouthFor(level: number, tone: number): Mouth {
  // Quiet parts between words close the lips.
  const open = Math.min(1, 1.15 * Math.max(0, level - 0.05) ** 0.7);
  const near = (at: number) => Math.max(0, 1 - Math.abs(tone - at) * 4);
  return {
    ou: open * near(0) * 0.8,
    oh: open * near(0.25) * 0.8,
    aa: open * near(0.5) * 0.85,
    ee: open * near(0.75) * 0.7,
    ih: open * near(1) * 0.6,
  };
}

/** How far the lids are down, `t` seconds after a blink began. */
export const lidsAt = (t: number) => (t < 0 || t > 0.2 ? 0 : t < 0.07 ? t / 0.07 : 1 - (t - 0.07) / 0.13);
