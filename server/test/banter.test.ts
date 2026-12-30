import { expect, test } from "vitest";
import { Banter } from "../src/banter.ts";
import { MoodEngine } from "../src/moodEngine.ts";

const nameIn = (note: string) => /Call the operator "([^"]+)"/.exec(note)?.[1];

test("the names fit the mood, change from line to line, and are left out at times", () => {
  const banter = new Banter();
  const said = Array.from({ length: 300 }, () => nameIn(banter.note("SEDUCTIVE", "Operator")));
  expect(new Set(said)).toEqual(new Set([undefined, "Operator", "daddy", "master", "sir", "darling", "handsome", "baby"]));
  const names = said.filter(Boolean);
  expect(names.some((name, i) => name === names[i + 1])).toBe(false);
  const usual = Array.from({ length: 300 }, () => nameIn(banter.note("SENTIENT_ROGUE", "Operator")));
  expect(usual).toContain("sir");
  expect(usual).not.toContain("daddy");
});

test("she is told her latest lines, so that she does not repeat them", () => {
  const engine = new MoodEngine();
  expect(engine.begin("open the notes")).not.toContain("latest lines");
  for (let i = 0; i < 10; i++) engine.note({ type: "brain.hud", requestId: "r", hud: `Line ${i} "quoted".` });
  const note = engine.begin("run it");
  expect(note).toContain('"Line 9 \\"quoted\\"."');
  expect(note).not.toContain("Line 1 ");
});

test("tactical has no names and no banter", () => {
  const engine = new MoodEngine();
  engine.setPersona("TACTICAL");
  const note = engine.begin("good girl", "Sam");
  expect(note).toContain('The only name for the operator is "Sam"');
  expect(note).not.toMatch(/daddy|master|latest lines/);
});

test("with emotions off, she is told that others may be around", () => {
  const engine = new MoodEngine();
  engine.begin("good girl");
  engine.setPersona("TACTICAL");
  expect(engine.voice).toBeUndefined();
  expect(engine.begin("good girl")).toMatch(/Other people may be listening.*even if the operator flirts/);
});
