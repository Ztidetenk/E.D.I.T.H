import { MOODS } from "@edith/shared/mood";
import { describe, expect, it } from "vitest";
import { lidsAt, mouthFor, PLAIN, STANCE, stanceOf } from "./acting";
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
  expect(stanceOf("ANNOYED", true)).toBe(STANCE.ANNOYED);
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
