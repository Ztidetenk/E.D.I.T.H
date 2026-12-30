/** Turns of a bone, in radians, for a model that looks at the viewer. `x` nods, `y` turns, `z` leans. */
export type Turn = readonly [x: number, y: number, z: number];

/**
 * Where a hand goes, written for her right hand: `x` below 0 is her right side, `z` is towards the viewer. In metres
 * for a body of 1.70 m, from the middle of her shoulders or from the joint of her head.
 */
export interface Reach {
  from: "chest" | "head";
  wrist: Turn;
  /** Which way the elbow points, the fingers, and the palm. */
  elbow: Turn;
  point: Turn;
  palm: Turn;
  /** How far the fingers are bent, from the index to the little one. */
  curl: readonly [number, number, number, number];
  /** How far the index and middle finger are apart. */
  spread?: number;
}

/** What a move adds to the way she stands. */
export interface Body {
  /** Where her hips go, in metres for a body of 1.70 m. */
  hips?: Turn;
  tilt?: Turn;
  spine?: Turn;
  chest?: Turn;
  head?: Turn;
  shoulders?: number;
  right?: Reach;
  left?: Reach;
  /** How high each foot is off the floor. */
  feet?: readonly [left: number, right: number];
  /** How far she has turned around herself. */
  spin?: number;
  /** Shapes of the face, by the names that every VRM model has. */
  face?: Partial<Record<"happy" | "angry" | "sad" | "relaxed" | "surprised", number>>;
  /** 1 if all of her has to be in view, and more if she needs room above her head. */
  wide?: number;
}

/** Moves of her body. The ones of her face alone are not here. */
export type BodyMove =
  | "chin" | "cross" | "shrug" | "point" | "hair" | "lean" | "facepalm" | "laugh" | "hide" | "peace"
  | "wave" | "stretch" | "bow" | "spin" | "dance";

const LOOSE = [0.2, 0.28, 0.36, 0.44] as const;
const OPEN = [0.05, 0.05, 0.1, 0.15] as const;

const soft = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
const mix = (a: Turn, b: Turn, t: number): Turn => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const wave = (t: number, pace: number, at = 0) => Math.sin(t * Math.PI * 2 * pace + at);

/** How she holds herself `t` seconds into a move. */
export const BODY: Record<BodyMove, (t: number) => Body> = {
  chin: () => ({
    right: { from: "head", wrist: [-0.05, -0.118, 0.12], elbow: [-0.45, -1, 0.25], point: [0.35, 1, 0], palm: [0.55, 0.1, -0.85], curl: [0.7, 0.82, 0.94, 1.06] },
  }),
  cross: (t) => ({
    hips: [0.03, 0, 0], tilt: [0, 0, 0.05], spine: [-0.03, 0, -0.05], head: [-0.03, 0.05 * wave(t, 0.12), -0.05],
    right: { from: "chest", wrist: [0.08, -0.24, 0.2], elbow: [-1, -0.7, -0.2], point: [1, 0.12, -0.25], palm: [-0.2, -0.3, -1], curl: LOOSE },
    left: { from: "chest", wrist: [0.06, -0.2, 0.24], elbow: [-1, -0.7, -0.2], point: [1, 0.05, -0.35], palm: [-0.2, -0.4, -1], curl: LOOSE },
  }),
  shrug: () => ({
    shoulders: 0.2, head: [0.02, 0, 0.14], chest: [-0.03, 0, 0],
    right: { from: "chest", wrist: [-0.27, -0.2, 0.22], elbow: [-0.2, -1, -0.4], point: [-0.6, 0.1, 0.8], palm: [0.1, 1, 0.25], curl: LOOSE },
    left: { from: "chest", wrist: [-0.27, -0.2, 0.22], elbow: [-0.2, -1, -0.4], point: [-0.6, 0.1, 0.8], palm: [0.1, 1, 0.25], curl: LOOSE },
  }),
  point: (t) => ({
    hips: [0, 0, 0.02], spine: [0.05, 0.12, 0], chest: [0, 0.12, 0], head: [0.02, -0.16, 0.06],
    right: { from: "chest", wrist: [-0.1, -0.05 + 0.012 * wave(t, 1.6), 0.4], elbow: [-0.6, -1, 0], point: [0.12, 0.08, 1], palm: [0.55, -0.8, 0], curl: [0, 1.25, 1.35, 1.4] },
  }),
  hair: (t) => {
    const go = soft((t - 0.75) / 0.6);
    return {
      hips: [0.025, 0, 0], tilt: [0, 0, 0.04], head: [-0.05 * go, 0.12 - 0.34 * go, -0.1 + 0.2 * go], chest: [-0.03, 0.06, 0],
      right: {
        from: "head", wrist: mix([-0.13, -0.03, 0.09], [-0.27, 0.0, -0.02], go), elbow: [-1, -0.7, 0.1],
        point: mix([0.25, 1, -0.45], [-0.6, 0.7, -0.5], go), palm: mix([1, -0.1, -0.2], [0.5, 0.3, -1], go), curl: OPEN,
      },
    };
  },
  lean: (t) => ({
    hips: [0.03 * wave(t, 0.22), -0.015, -0.07], tilt: [0.16, 0, 0], spine: [0.14, 0, 0], chest: [0.1, 0, 0], head: [-0.28, 0, 0.12],
  }),
  facepalm: (t) => ({
    spine: [0.04, 0, 0], head: [0.2, 0.05 + 0.05 * wave(t, 0.7), 0.04], face: { sad: 0.2 },
    right: { from: "head", wrist: [-0.09, -0.01, 0.15], elbow: [-0.7, -1, 0.3], point: [0.65, 0.8, -0.1], palm: [0.2, -0.1, -1], curl: OPEN },
  }),
  laugh: (t) => ({
    shoulders: 0.05 + 0.05 * wave(t, 4.2), spine: [-0.05 + 0.012 * wave(t, 4.2), 0, 0], head: [-0.12 + 0.03 * wave(t, 4.2), 0.08, 0.1], face: { happy: 0.75 },
    right: { from: "head", wrist: [-0.09, -0.1, 0.15], elbow: [-0.6, -1, 0.2], point: [0.8, 0.75, 0], palm: [0.3, 0, -1], curl: LOOSE },
  }),
  hide: (t) => ({
    shoulders: 0.12, spine: [0.05, 0, 0], head: [0.12, 0.09 * wave(t, 0.45), 0.05], face: { sad: 0.25 },
    right: { from: "head", wrist: [-0.09, -0.1, 0.11], elbow: [-0.35, -1, 0.35], point: [0.05, 1, -0.05], palm: [1, 0, -0.55], curl: LOOSE },
    left: { from: "head", wrist: [-0.09, -0.1, 0.11], elbow: [-0.35, -1, 0.35], point: [0.05, 1, -0.05], palm: [1, 0, -0.55], curl: LOOSE },
  }),
  peace: () => ({
    hips: [0.03, 0, 0], tilt: [0, 0, 0.06], spine: [0, 0, -0.05], head: [0, 0.05, 0.14], face: { happy: 0.5 },
    right: { from: "head", wrist: [-0.19, -0.05, 0.15], elbow: [-0.5, -1, 0], point: [0.15, 1, 0.05], palm: [0.15, 0, 1], curl: [0, 0, 1.4, 1.45], spread: 0.2 },
  }),
  wave: (t) => ({
    head: [0, 0, 0.09], hips: [0.02, 0, 0], tilt: [0, 0, 0.03], face: { happy: 0.45 },
    right: { from: "chest", wrist: [-0.3 + 0.035 * wave(t, 1.5), 0.13, 0.15], elbow: [-0.6, -1, -0.1], point: [0.45 * wave(t, 1.5, -0.5), 1, 0], palm: [0, 0, 1], curl: OPEN },
  }),
  stretch: (t) => {
    const up = soft((t - 0.3) / 1.2);
    return {
      wide: 1.3, hips: [0.02 * wave(t, 0.25), 0, 0.02 * up], spine: [-0.08 * up, 0, 0.07 * wave(t, 0.25)], chest: [-0.12 * up, 0, 0.05 * wave(t, 0.25)],
      head: [-0.15 * up, 0, 0.08 * wave(t, 0.25)], shoulders: 0.2 * up, face: { relaxed: 0.7 },
      right: { from: "chest", wrist: mix([-0.2, 0.1, 0.2], [-0.04, 0.5, 0.02], up), elbow: [-1, 0.2, 0.2], point: [0.5, 1, 0], palm: [0.4, 0.7, 0.4], curl: LOOSE },
      left: { from: "chest", wrist: mix([-0.2, 0.1, 0.2], [-0.02, 0.5, 0.05], up), elbow: [-1, 0.2, 0.2], point: [0.5, 1, 0], palm: [0.4, 0.7, 0.4], curl: LOOSE },
    };
  },
  bow: (t) => {
    const down = Math.min(soft(t / 1), soft((3.4 - t) / 1));
    return {
      wide: 1, hips: [0, -0.02 * down, -0.09 * down], tilt: [0.28 * down, 0, 0], spine: [0.26 * down, 0, 0], chest: [0.16 * down, 0, 0], head: [0.12 * down, 0, 0.05],
      right: { from: "chest", wrist: [-0.02, -0.12, 0.19], elbow: [-1, -0.6, 0], point: [1, 0.3, 0], palm: [0, 0, -1], curl: LOOSE },
      left: { from: "chest", wrist: [-0.36, -0.32, -0.02], elbow: [-0.5, -0.4, -1], point: [-0.8, -0.6, 0.1], palm: [0.2, -0.2, 1], curl: LOOSE },
    };
  },
  spin: (t) => {
    const turn = soft((t - 0.25) / 1.7);
    const out = Math.sin(Math.PI * turn);
    return {
      wide: 1, spin: Math.PI * 2 * turn, hips: [0, 0.01 * out, 0], feet: [0.04 * out * Math.max(0, wave(t, 1.2)), 0.04 * out * Math.max(0, -wave(t, 1.2))], head: [-0.04, 0.2 * out, 0.05], face: { happy: 0.4 },
      right: { from: "chest", wrist: mix([-0.24, -0.42, 0.06], [-0.42, -0.14, 0.1], out), elbow: [-0.6, -0.5, -1], point: [-1, -0.2, 0.2], palm: [0, -1, 0.2], curl: LOOSE },
      left: { from: "chest", wrist: mix([-0.24, -0.42, 0.06], [-0.42, -0.14, 0.1], out), elbow: [-0.6, -0.5, -1], point: [-1, -0.2, 0.2], palm: [0, -1, 0.2], curl: LOOSE },
    };
  },
  dance: (t) => {
    // Two beats a second. Her hips go from side to side over two of them, and her arms take turns. Halfway she turns
    // around with both arms up, and then goes on lower and wider.
    const side = wave(t, 1);
    const beat = Math.abs(Math.cos(t * Math.PI * 2));
    const slow = wave(t, 0.25);
    const high = Math.min(soft((t - 3.6) / 0.6), soft((6 - t) / 0.7));
    const wild = soft((t - 5.6) / 0.8);
    const arm = (up: number): Reach => ({
      from: "chest",
      wrist: mix([-0.24 - 0.07 * up, -0.08 + (0.2 + 0.1 * wild) * up, 0.2 - 0.06 * up], [-0.13, 0.36, 0.06], high),
      elbow: [-0.9, -0.8 + 0.8 * high, -0.1], point: [0.1 - 0.35 * up, 1, 0.15], palm: [0.6, 0, 0.8], curl: LOOSE,
    });
    return {
      wide: 1.12, spin: Math.PI * 2 * soft((t - 4) / 1.5),
      hips: [(0.07 + 0.03 * wild) * side, -0.035 - 0.02 * beat - 0.02 * wild, 0], tilt: [0, (0.16 + 0.1 * wild) * slow, 0.12 * side], spine: [0, 0, -0.1 * side],
      chest: [0.03 * beat, -0.18 * slow, -0.08 * side], head: [0.05 * beat - 0.08 * high, 0.12 * slow, 0.11 * side], shoulders: 0.06 * beat + 0.1 * high,
      feet: [0.045 * Math.max(0, -side - 0.3), 0.045 * Math.max(0, side - 0.3)], face: { happy: 0.5 },
      right: arm(side), left: arm(-side),
    };
  },
};

const PLEASE = "(?:(?:hey|ok|okay|now|so|edith|e\\.d\\.i\\.t\\.h\\.?|please|baby|babe|girl|can you|could you|will you|would you|let me see you|show me|do|go|a|the|your|some|and|just|try to|give me)[\\s,!]+)*";
const REST = "(?:[\\s,]+(?:for|to|at|me|us|everyone|the|camera|please|now|again|edith|baby|babe|a|bit|little|once|twice|around|move|sign|pose|dance|moves|time|one|more))*[\\s.!?~]*";
const WORDS: [BodyMove | "wink", string][] = [
  ["dance", "danc(?:e|ing)(?: move)?"],
  ["spin", "(?:spin|twirl|turn) around|spin|twirl"],
  ["wave", "wave|say (?:hi|hello|bye)|wave (?:your )?hands?"],
  ["bow", "bow|take a bow|bow down|curtsy"],
  ["stretch", "stretch"],
  ["cross", "(?:cross|fold) your arms"],
  ["shrug", "shrug"],
  ["hair", "(?:flip|flick|fix|play with) your hair|hair flip"],
  ["lean", "lean (?:in|forward|closer)|come closer"],
  ["facepalm", "face ?palm"],
  ["laugh", "laugh|giggle"],
  ["hide", "hide your face|cover your face|blush"],
  ["peace", "(?:peace|victory|v)(?: sign)?"],
  ["point", "point"],
  ["chin", "think"],
  ["wink", "wink"],
];
const ASKS = WORDS.map(([move, words]) => [move, new RegExp(`^\\s*${PLEASE}(?:${words})${REST}$`, "i")] as const);

/** The move that a command asks for and nothing else, as in "dance for me". */
export function askedMove(text: string): BodyMove | "wink" | null {
  return text.length > 80 ? null : (ASKS.find(([, words]) => words.test(text))?.[0] ?? null);
}

/** The moves in the menu. */
export const MENU: { value: BodyMove; label: string }[] = [
  { value: "dance", label: "Dance" },
  { value: "spin", label: "Spin" },
  { value: "wave", label: "Wave" },
  { value: "bow", label: "Bow" },
  { value: "stretch", label: "Stretch" },
  { value: "cross", label: "Cross arms" },
  { value: "hair", label: "Hair flip" },
  { value: "lean", label: "Lean in" },
  { value: "peace", label: "Peace sign" },
  { value: "point", label: "Point at you" },
  { value: "shrug", label: "Shrug" },
  { value: "laugh", label: "Laugh" },
  { value: "facepalm", label: "Facepalm" },
  { value: "hide", label: "Hide her face" },
];
