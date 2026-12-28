import { expect, test } from "vitest";
import { asksToLook, isScan } from "./phrases";
import { coverView, follow, isTaggedFace, placeTag, type Detection } from "./targets";

const person = (x: number, score = 0.9): Detection => ({ label: "person", score, box: { x, y: 0, w: 100, h: 200 } });

test("a moving target keeps its identity", () => {
  const [first] = follow([], [person(0)], 0);
  const [moved] = follow([first!], [person(20)], 50);
  expect(moved).toMatchObject({ id: first!.id, firstSeen: 0, lastSeen: 50 });
  expect(moved!.box.x).toBe(10);
});

test("two people do not swap", () => {
  const before = follow([], [person(0, 0.9), person(300, 0.8)], 0);
  const after = follow(before, [person(305, 0.95), person(5, 0.7)], 50);
  const idAt = (x: number) => after.find((t) => Math.abs(t.box.x - x) < 20)!.id;
  expect(idAt(0)).toBe(before[0]!.id);
  expect(idAt(300)).toBe(before[1]!.id);
});

test("one thing with two names is one target, and keeps its identity when the name changes", () => {
  const as = (label: string, score: number) => ({ ...person(0, score), label });
  const [cat, ...rest] = follow([], [as("dog", 0.5), as("cat", 0.6)], 0);
  expect(cat!.label).toBe("cat");
  expect(rest).toEqual([]);
  expect(follow([cat!], [as("dog", 0.7)], 50)).toMatchObject([{ id: cat!.id, label: "dog" }]);
  expect(follow([], [person(0), as("face", 0.9)], 0)).toHaveLength(2);
});

test("a target survives a missed frame, then goes away", () => {
  const seen = follow([], [person(0)], 0);
  expect(follow(seen, [], 300)).toHaveLength(1);
  expect(follow(seen, [], 500)).toHaveLength(0);
});

test("a face is only tagged when its person is not", () => {
  const face: Detection = { label: "face", score: 0.9, box: { x: 30, y: 10, w: 40, h: 40 } };
  const both = follow([], [person(0), face], 0);
  expect(isTaggedFace(both.find((t) => t.label === "face")!, both)).toBe(true);
  const alone = follow([], [person(400), face], 0);
  expect(isTaggedFace(alone.find((t) => t.label === "face")!, alone)).toBe(false);
});

test("boxes line up with a video that is cropped to fill the view", () => {
  const toView = coverView({ w: 1000, h: 500 }, { w: 1000, h: 1000 });
  expect(toView({ x: 500, y: 250, w: 100, h: 50 })).toEqual({ x: 500, y: 500, w: 200, h: 100 });
});

test("tags stay in the clear area and off each other", () => {
  const area = { x: 300, y: 0, w: 800, h: 400 };
  const size = { w: 200, h: 80 };
  expect(placeTag({ x: 400, y: 50, w: 100, h: 100 }, size, area, [])).toMatchObject({ x: 532 });
  expect(placeTag({ x: 900, y: 50, w: 190, h: 100 }, size, area, [])).toMatchObject({ x: 668 });
  expect(placeTag({ x: 0, y: 0, w: 1400, h: 400 }, size, area, [])).toMatchObject({ x: 886 });
  expect(placeTag({ x: 1300, y: 50, w: 50, h: 100 }, size, area, [])).toMatchObject({ x: 900 });
  const first = placeTag({ x: 400, y: 50, w: 100, h: 100 }, size, area, [])!;
  const second = placeTag({ x: 400, y: 60, w: 100, h: 100 }, size, area, [first])!;
  expect(second.y).toBeGreaterThanOrEqual(first.y + first.h);
  expect(placeTag({ x: 400, y: 0, w: 100, h: 100 }, size, { ...area, h: 90 }, [{ ...first, y: 0 }])).toBeNull();
});

test("scan phrases match whole sentences only", () => {
  for (const said of ["Scan this.", "scan target", "scan my screen", "What am I looking at?"]) expect(isScan(said)).toBe(true);
  for (const said of ["scan this repo for secrets", "don't scan this", "scan"]) expect(isScan(said)).toBe(false);
});

test("a command about my screen takes the screen, never the camera", () => {
  const text = "Look at my screen and fix this";
  expect(asksToLook(text, "screen")).toBe(true);
  expect(asksToLook(text, "camera")).toBe(false);
  expect(asksToLook("refactor the screen component", "screen")).toBe(false);
});
