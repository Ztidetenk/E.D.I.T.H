import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { Bond, type Treatment } from "../src/bond.ts";
import { MoodEngine } from "../src/moodEngine.ts";

function setUp(file: string | null = null) {
  let now = new Date(2026, 11, 29, 14, 0);
  const bond = new Bond(file, () => now);
  const after = (hours: number, treatment: Treatment = "command") => {
    now = new Date(now.getTime() + hours * 3_600_000);
    return bond.hear(treatment);
  };
  return { bond, after };
}

test("praise brings her closer and insults push her away", () => {
  const { bond, after } = setUp();
  expect(after(0)).toContain("fond");
  for (let i = 0; i < 10; i++) after(0, "praise");
  expect(after(0)).toContain("attached");
  for (let i = 0; i < 30; i++) after(0, "insult");
  expect(bond.closeness).toBe(0);
  expect(after(0)).toContain("guarded");
});

test("days apart let it fade, but never to nothing and never upwards", () => {
  const { bond, after } = setUp();
  after(0);
  after(48);
  expect(bond.closeness).toBeCloseTo(30 + 2 * 0.25 - 4);
  after(24 * 365);
  expect(bond.closeness).toBeCloseTo(15.25);
  for (let i = 0; i < 2; i++) after(0, "insult");
  after(24 * 30);
  expect(bond.closeness).toBeLessThan(5);
});

test("she remarks on a long absence and on late nights only", () => {
  const { after } = setUp();
  expect(after(0)).not.toContain("Also");
  expect(after(1)).not.toContain("Also");
  expect(after(5)).toContain("away for about 5 hours");
  expect(after(6)).toMatch(/6 hours, and it is the middle of the night/);
  expect(after(1)).not.toContain("away");
  expect(after(72)).toContain("3 days");
});

test("it survives a restart", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "bond-"));
  const file = path.join(dir, "home", "bond.json");
  setUp(file).after(0, "praise");
  expect(new Bond(file).closeness).toBe(34);
  rmSync(dir, { recursive: true });
});

test("an insult annoys her, ends the teasing, and the note carries the feeling", () => {
  const engine = new MoodEngine();
  engine.begin("good girl");
  engine.begin("you're so useless");
  expect(engine.message).toMatchObject({ mood: "ROAST_MODE", reason: "You were rude to her" });
  engine.end("done");
  expect(engine.begin("fix this stupid bug")).toContain("fond");
  expect(engine.message.mood).toBe("SENTIENT_ROGUE");
});

test("TACTICAL leaves feelings out", () => {
  const engine = new MoodEngine();
  engine.setPersona("TACTICAL");
  expect(engine.begin("good girl")).not.toMatch(/fond|attached|guarded/);
});
