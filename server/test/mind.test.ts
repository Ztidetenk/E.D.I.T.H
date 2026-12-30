import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { takeMemories } from "@edith/shared/mind";
import { Characters } from "../src/mind/characters.ts";
import { Mind } from "../src/mind/index.ts";
import { Memory } from "../src/mind/memory.ts";
import { StreamReader } from "../src/streamReader.ts";

let dir: string;
beforeEach(() => void (dir = mkdtempSync(path.join(tmpdir(), "edith-mind-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("takes the memory tags out of a reply, but not out of code", () => {
  const reader = new StreamReader("r1");
  const code = "```html\n<remember>x</remember>\n```";
  reader.read(JSON.stringify({ type: "result", subtype: "success", result: `<hud>Noted.</hud>\nFine.\n${code}\n<remember>Has a dog,\n Rex</remember>\n<forget>#3</forget>` }));
  expect(reader.memories).toEqual({ remember: ["Has a dog, Rex"], forget: [3] });
  expect(reader.result!.event).toMatchObject({ hud: "Noted.", text: `Fine.\n${code}` });
  expect(takeMemories("Done.\n<remember>Has a d").text).toBe("Done.\n");
});

test("keeps facts over a restart, without repeats and secrets", () => {
  const file = path.join(dir, "memory.json");
  const memory = new Memory(file);
  expect(memory.remember("Has a dog called Rex")).toBe("Has a dog called Rex");
  expect(memory.remember("has a dog called rex")).toBeNull();
  for (const secret of ["Their password is hunter2", "Uses sk-ant-REDACTED", "Card 4111 1111 1111 1111"]) {
    expect(memory.remember(secret)).toBeNull();
  }
  memory.remember("Studies physics");
  memory.forget(1);
  const again = new Memory(file);
  expect(again.facts.map((fact) => fact.text)).toEqual(["Studies physics"]);
  again.remember("Likes tea");
  expect(again.facts.at(-1)!.id).toBe(3);
});

test("never writes over a file it cannot read", () => {
  const file = path.join(dir, "memory.json");
  writeFileSync(file, '{"facts": [oops');
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  new Memory(file).remember("Likes tea");
  expect(readFileSync(file, "utf8")).toBe('{"facts": [oops');
  expect(log).toHaveBeenCalledOnce();
  log.mockRestore();
});

test("instructions stay the same within a conversation, and older facts come up by word", () => {
  let now = 0;
  const memory = new Memory(null, () => now);
  memory.remember("Has two dogs in Oslo");
  for (let i = 0; i < 40; i++) memory.remember(`Filler ${i}`);
  const brief = memory.brief("s1");
  expect(brief).not.toContain("Oslo");
  expect(memory.recall("what does my dog eat?")).toContain("Has two dogs in Oslo");
  expect(memory.recall("what do you think about this?")).toBe("");
  memory.remember("Likes tea");
  expect(memory.brief("s1")).toBe(brief);
  now += 61 * 60_000;
  expect(memory.brief("s1")).toContain("Likes tea");
  memory.remember("Plays chess");
  expect(memory.brief(null)).toContain("Plays chess");
  memory.remember("Has a cat");
  memory.refresh();
  expect(memory.brief("s1")).toContain("Has a cat");
});

test.each([
  ["Talk like a noir detective", "noir-detective"],
  ["Edith, can you act like the stoic butler?", "stoic-butler"],
  ["ok, switch to late-night DJ", "late-night-dj"],
  ["Please talk to me like a gen z", "gen-z"],
  ["Write a story about a noir detective", null],
  ["What is it like to be a farmer?", null],
  ["I want to be a chess coach", null],
])("%s -> %s", (said, character) => {
  const characters = new Characters();
  characters.hear(said);
  expect(characters.current).toBe(character);
});

test("goes back to herself, and remembers the character over a restart", () => {
  const file = path.join(dir, "character.json");
  new Characters(file).play("gremlin");
  const characters = new Characters(file);
  expect(characters.current).toBe("gremlin");
  expect(characters.brief()).toContain("a little feral");
  expect(characters.hear("Why did the build go back to normal?")).toBe(false);
  expect(characters.hear("Be yourself again")).toBe(true);
  expect(characters.current).toBeNull();
  expect(characters.brief()).toBe("");
});

test("the note names the character only while emotions are on", () => {
  const mind = new Mind();
  mind.characters.play("farmer");
  expect(mind.note("hi", true)).toContain("Farmer");
  expect(mind.note("hi", false)).toBe("");
});
