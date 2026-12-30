import { MOODS } from "@edith/shared/mood";
import { describe, expect, it } from "vitest";
import { glitchOf, lidsAt, mouthFor, Moves, PLAIN, STANCE, stanceOf } from "./acting";
import { askedMove, BODY, MENU } from "./body";
import { vrmProblem } from "./files";

const glb = (json: string, magic = 0x46546c67) => {
  const text = new TextEncoder().encode(json);
  const data = new Uint8Array(20 + text.length);
  const view = new DataView(data.buffer);
  view.setUint32(0, magic, true);
  view.setUint32(12, text.length, true);
  data.set(text, 20);
  return data.buffer;
};

describe("her mouth", () => {
  const widest = (tone: number) => Object.entries(mouthFor(1, tone)).sort((a, b) => b[1] - a[1])[0]![0];
  it("is round for dark sounds and wide for bright ones", () => {
    expect([0, 0.25, 0.5, 0.75, 1].map(widest)).toEqual(["ou", "oh", "aa", "ee", "ih"]);
  });
  it("is closed between words", () => {
    expect(Object.values(mouthFor(0.05, 0.5)).every((v) => v === 0)).toBe(true);
  });
  it("never opens further than the model allows", () => {
    for (let tone = 0; tone <= 1; tone += 0.05) expect(Object.values(mouthFor(1, tone)).reduce((a, b) => a + b)).toBeLessThanOrEqual(1);
  });
});

it("has a face for every mood", () => {
  for (const mood of MOODS) expect(Object.keys(STANCE[mood].face).length).toBeGreaterThan(0);
});

it("stands neutral in TACTICAL, and with the operator's own model instead of flirting", () => {
  expect(stanceOf(null, false)).toBe(PLAIN);
  expect(stanceOf("SEDUCTIVE", true)).toBe(PLAIN);
  expect(stanceOf("UNFILTERED_TEASE", true)).toBe(STANCE.SENTIENT_ROGUE);
  expect(stanceOf("ROAST_MODE", true)).toBe(STANCE.ROAST_MODE);
});

describe("her moves", () => {
  /** The strongest that each move got while she waited or spoke for some seconds. */
  const watch = (stance: typeof PLAIN, seconds: number, voice: (t: number) => number, moves = new Moves()) => {
    const most = { ...moves.now };
    for (let t = 0; t < seconds; t += 1 / 60) {
      moves.step(1 / 60, voice(t), stance);
      for (const move of Object.keys(most) as (keyof typeof most)[]) most[move] = Math.max(most[move], moves.now[move]);
    }
    return most;
  };
  it("shows all of them in time, and always goes back to rest", () => {
    const moves = new Moves();
    const { idle, moves: spoken } = STANCE.SENTIENT_ROGUE;
    const quiet = watch(STANCE.SENTIENT_ROGUE, 900, () => 0, moves);
    for (const move of idle) expect(quiet[move]).toBe(1);
    const talk = watch(STANCE.SENTIENT_ROGUE, 900, () => 0.8, moves);
    for (const move of spoken) expect(talk[move]).toBe(1);
    watch(PLAIN, 10, () => 0, moves);
    expect(Object.values(moves.now).every((v) => v === 0)).toBe(true);
  });
  it("begins one as she starts to speak, and tips her head while she does", () => {
    const moves = new Moves(() => 0);
    watch(STANCE.UNFILTERED_TEASE, 0.3, () => 0.8, moves);
    expect(moves.now.wink).toBeGreaterThan(0.9);
    expect(moves.lean).not.toBe(0);
  });
  it("makes none without a mood", () => {
    expect(Object.values(watch(PLAIN, 120, (t) => (t % 9 < 5 ? 0.8 : 0))).every((v) => v === 0)).toBe(true);
  });
  it("does what the operator asks for in every mood, once", () => {
    const moves = new Moves();
    moves.ask("dance");
    expect(watch(PLAIN, 5, () => 0, moves).dance).toBe(1);
    watch(PLAIN, 8, () => 0, moves);
    expect(moves.now.dance).toBe(0);
  });
});

it("glitches for the rogue and the roast only", () => {
  expect(MOODS.filter((mood) => glitchOf(mood) > 0).sort()).toEqual(["ROAST_MODE", "SENTIENT_ROGUE"]);
  expect(glitchOf(null)).toBe(0);
});

it("closes her eyes for a moment only", () => {
  expect([-1, 0.07, 0.5].map(lidsAt)).toEqual([0, 1, 0]);
});

describe("the operator's own file", () => {
  it("takes both versions of VRM", () => {
    expect(vrmProblem(glb('{"extensions":{"VRM":{}}}'))).toBeNull();
    expect(vrmProblem(glb('{"extensions":{"VRMC_vrm":{}}}'))).toBeNull();
  });
  it("says what is wrong with anything else", () => {
    expect(vrmProblem(glb('{"extensions":{}}'))).toMatch(/not a VRM character/);
    expect(vrmProblem(glb("{}", 1))).toMatch(/not a VRM file/);
    expect(vrmProblem(new ArrayBuffer(3))).toMatch(/not a VRM file/);
  });
});

describe("a command that asks for a move", () => {
  it("is understood in many words", () => {
    expect(["Dance!", "can you dance for me?", "hey edith, please wave at me", "Cross your arms", "do a hair flip", "turn around", "take a bow", "wink"].map(askedMove)).toEqual(
      ["dance", "dance", "wave", "cross", "hair", "spin", "bow", "wink"],
    );
  });
  it("is not mixed up with work", () => {
    for (const text of ["spin up a server", "explain the wave function", "wave.ts has a bug, fix it", "point the domain at vercel", "what is a dance?", "stretch the image to full width", "think about the plan"])
      expect(askedMove(text), text).toBeNull();
  });
});

it("ends every move of her body where it can fade out", () => {
  for (const { value } of MENU) expect(BODY[value](0)).toBeTruthy();
  // She faces the viewer again after a turn.
  expect(BODY.spin(2.6).spin).toBeCloseTo(Math.PI * 2);
});
