import { expect, test } from "vitest";
import { differs, frameTimes } from "./media";

test("spreads the stills over the whole video", () => {
  expect(frameTimes(0.05)).toEqual([0, 0, 0, 0]);
  const short = frameTimes(10);
  expect(short).toHaveLength(11);
  expect(short.at(-1)).toBeCloseTo(9.9);
  const long = frameTimes(3600);
  expect(long).toHaveLength(24);
  expect([long[0], long.at(-1)]).toEqual([0, 3599.9]);
});

test("notices a small change, but not compression noise", () => {
  const still = new Uint8ClampedArray(64 * 36 * 4).fill(100);
  const noisy = still.map((v, i) => v + (i % 3));
  const typed = still.slice();
  typed.fill(200, 400, 404);
  expect(differs(still, noisy)).toBe(false);
  expect(differs(still, typed)).toBe(true);
});
