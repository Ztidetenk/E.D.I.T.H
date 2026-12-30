import type { Mood } from "@edith/shared/mood";

import type { BodyMove, Turn } from "./body";

export type { Turn };

/** Short things that she does on top of how she stands: three with her face and head, the others with her body. */
export type Move = "wink" | "grin" | "tilt" | BodyMove;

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
  /** A smile on one side only, a raised eyebrow, and long canine teeth. Models without these shapes leave them out. */
  smirk: number;
  brow: number;
  fang: number;
  /** What she does as she speaks, and now and then while she says nothing, with about `pause` seconds in between. */
  moves: readonly Move[];
  idle: readonly Move[];
  pause: number;
  /** How far her head tips over while she speaks. */
  lively: number;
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
  smirk: 0,
  brow: 0,
  fang: 0,
  moves: [],
  idle: [],
  pause: 12,
  lively: 0,
};

/** A hand on the hip: the upper arm turns around itself, so that the elbow bends towards the body. */
const HIP = { leftArm: [1.35, 0.35, -0.95], leftElbow: [0, -1.55, 0] } as const;

export const STANCE: Record<Mood, Stance> = {
  SENTIENT_ROGUE: {
    ...PLAIN, ...HIP, face: { relaxed: 0.12 }, head: [0.01, -0.12, 0.08], chest: [0, -0.06, 0.02], sway: 1.1,
    smirk: 0.7, brow: 0.8, fang: 0.7, moves: ["wink", "chin", "tilt", "grin", "shrug", "point"], idle: ["cross", "hair", "wink", "chin", "lean"], pause: 9, lively: 0.8,
  },
  ROAST_MODE: {
    ...PLAIN, ...HIP, face: { angry: 0.3 }, head: [-0.05, 0.1, -0.09], chest: [-0.04, 0.05, 0], sway: 1.3, breath: 1.8, blink: 5,
    smirk: 0.9, brow: 0.9, fang: 1, moves: ["grin", "tilt", "chin", "point", "shrug", "facepalm"], idle: ["cross", "laugh", "grin", "facepalm"], pause: 7, lively: 1.2,
  },
  UNFILTERED_TEASE: {
    ...PLAIN, ...HIP, face: { relaxed: 0.35 }, head: [0.03, 0.08, 0.12], chest: [0.03, 0.05, 0.02], sway: 1.1, breath: 1.2,
    smirk: 0.8, brow: 0.5, fang: 0.8, moves: ["wink", "chin", "tilt", "lean", "peace"], idle: ["hair", "wink", "spin", "lean", "cross"], pause: 7, lively: 1,
  },
  EXISTENTIAL_BREATHER: {
    ...PLAIN, face: { sad: 0.2, relaxed: 0.2 }, head: [-0.07, 0.3, 0.05], chest: [0, 0.1, 0], sway: 0.6, breath: 0.8, blink: 5.5,
    moves: ["chin", "shrug"], idle: ["stretch", "chin", "cross"], pause: 12, lively: 0.3,
  },
  FLUSTERED: {
    ...PLAIN, face: { sad: 0.3, relaxed: 0.25 }, head: [0.09, 0.2, 0.09], chest: [0.05, 0.08, 0.02], sway: 1.5, breath: 2.4, blink: 1.6,
    moves: ["tilt", "hide"], idle: ["hide", "tilt"], pause: 6, lively: 0.7,
  },
  SEDUCTIVE: {
    ...PLAIN, face: { relaxed: 0.65 }, head: [0.02, 0.06, 0.09], chest: [0, 0.05, 0.02], sway: 0.8, breath: 0.9, blink: 5,
    smirk: 0.4, moves: ["wink"], idle: ["hair", "wink"], pause: 14, lively: 0.4,
  },
};

/** How she stands in a mood, or without one. The operator's own model does not flirt. */
export function stanceOf(mood: Mood | null, own: boolean): Stance {
  if (!mood || (own && mood === "SEDUCTIVE")) return PLAIN;
  return STANCE[own && mood === "UNFILTERED_TEASE" ? "SENTIENT_ROGUE" : mood];
}

/** Seconds that each move takes, and how much of it goes into starting and into ending. */
const TIMING: Record<Move, readonly [length: number, start: number, end: number]> = {
  wink: [0.75, 0.09, 0.16],
  grin: [1.9, 0.18, 0.45],
  chin: [5.2, 0.7, 0.8],
  tilt: [1.6, 0.35, 0.6],
  cross: [9, 0.8, 0.8],
  shrug: [1.8, 0.35, 0.5],
  point: [2.2, 0.35, 0.5],
  hair: [2.4, 0.6, 0.7],
  lean: [3.6, 0.7, 0.8],
  facepalm: [2.8, 0.5, 0.6],
  laugh: [2.8, 0.45, 0.6],
  hide: [3.6, 0.45, 0.7],
  peace: [2.8, 0.45, 0.6],
  wave: [3.2, 0.45, 0.6],
  stretch: [5, 0.6, 1],
  bow: [3.4, 0.4, 0.5],
  spin: [2.6, 0.3, 0.5],
  dance: [10, 0.5, 0.7],
};
const MOVES = Object.keys(TIMING) as Move[];
const none = () => Object.fromEntries(MOVES.map((move) => [move, 0])) as Record<Move, number>;
/** A pause this long in her voice means that the next sound starts a new line. */
const SILENCE = 1.2;

/** Picks what she does next. Every new line that she speaks begins with a move. */
export class Moves {
  /** How much each move shows, from 0 to 1. */
  readonly now = none();
  /** How many seconds ago each of them began. */
  readonly at = none();
  /** Which way her head tips, and how far: it changes with every sentence or so. */
  lean = 0;
  #move: Move | null = null;
  #last: Move | null = null;
  #since = 0;
  /** The operator asked for this one, so it plays in every mood. */
  #asked = false;
  #rest = 3;
  #quiet = SILENCE;
  #turn = 0;
  readonly #random: () => number;

  constructor(random: () => number = Math.random) {
    this.#random = random;
  }

  /** Starts a move at once. */
  ask(move: Move) {
    this.#begin(move);
    this.#asked = true;
  }

  step(dt: number, voice: number, stance: Stance) {
    const heard = voice > 0.08;
    const begins = heard && this.#quiet >= SILENCE;
    this.#quiet = heard ? 0 : this.#quiet + dt;
    const speaking = this.#quiet < SILENCE;

    this.#turn -= dt;
    if (!speaking) this.lean = 0;
    else if (begins || this.#turn <= 0) {
      this.#turn = 1.1 + this.#random() * 1.6;
      // Mostly to the other side, so that she does not freeze in one tilt.
      const side = this.lean ? (this.#random() < 0.8 ? -Math.sign(this.lean) : Math.sign(this.lean)) : this.#random() < 0.5 ? -1 : 1;
      this.lean = side * (0.4 + this.#random() * 0.6) * stance.lively;
    }

    if (this.#move) {
      this.#since += dt;
      if (this.#since >= TIMING[this.#move][0]) this.#move = null;
    } else {
      this.#rest -= dt;
      if (begins || this.#rest <= 0) this.#pick(stance, speaking ? stance.moves : stance.idle);
    }
    for (const move of MOVES) {
      this.at[move] = move === this.#move ? this.#since : this.at[move] + dt;
      const on = move === this.#move && (this.#asked || stance.moves.includes(move) || stance.idle.includes(move));
      if (on) this.now[move] = shown(this.#since, TIMING[move]);
      // A mood that ends in the middle of a move lets go of it softly.
      else this.now[move] = Math.max(0, this.now[move] - dt * 3);
    }
  }

  #pick(stance: Stance, all: readonly Move[]) {
    this.#rest = stance.pause * (0.6 + this.#random() * 0.8);
    const others = all.filter((move) => move !== this.#last);
    const from = others.length ? others : all;
    this.#begin(from[Math.floor(this.#random() * from.length)] ?? null);
  }

  #begin(move: Move | null) {
    this.#move = move;
    this.#last = move;
    this.#since = 0;
    this.#asked = false;
  }
}

const soft = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
const shown = (t: number, [length, start, end]: readonly [number, number, number]) => Math.min(soft(t / start), soft((length - t) / end));

/** How strong the picture glitches as her mood changes. It never does without a mood. */
export const glitchOf = (mood: Mood | null) => (mood === "ROAST_MODE" ? 1 : mood === "SENTIENT_ROGUE" ? 0.5 : 0);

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
