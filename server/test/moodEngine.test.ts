import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { lastMood, type MoodMessage, stripMood } from "@edith/shared/mood";
import type { BrainEvent } from "@edith/shared/protocol";
import { systemPrompt } from "../src/edithBrain.ts";
import { MoodEngine } from "../src/moodEngine.ts";
import { StreamReader } from "../src/streamReader.ts";

function setUp() {
  const sent: MoodMessage[] = [];
  const engine = new MoodEngine((m) => sent.push(m));
  /** One whole command. Returns the mood it was answered in. */
  const say = (text: string, during: () => void = () => {}) => {
    engine.begin(text);
    during();
    const { mood } = engine.message;
    engine.end("done");
    return mood;
  };
  return { engine, sent, say };
}
const shell = (engine: MoodEngine, command: string, isError: boolean) => {
  const id = { requestId: "r", toolUseId: "t" };
  engine.note({ type: "brain.tool", ...id, name: "Bash", target: command } satisfies BrainEvent);
  engine.note({ type: "brain.toolResult", ...id, isError } satisfies BrainEvent);
};

test.each(["good girl", "Good girl.", "You're such a good girl", "that's my  good girl!", "EDITH, whose good girl are you?"])(
  "'%s' makes her seductive for two commands, then flustered, then herself",
  (text) => {
    const { say } = setUp();
    expect([say(text), say("fix the login page"), say("open the notes"), say("what is ohm")]).toEqual(["SEDUCTIVE", "SEDUCTIVE", "FLUSTERED", "TSUNDERE"]);
  },
);

test("other girls and goods do not", () => {
  const { say } = setUp();
  for (const text of ["find a good girls school", "goodgirl.com", "is it a good idea, girl"]) expect(say(text)).toBe("TSUNDERE");
});

test("saying it again starts the two commands over", () => {
  const { say } = setUp();
  expect([say("good girl"), say("good girl"), say("go on"), say("go on")]).toEqual(["SEDUCTIVE", "SEDUCTIVE", "SEDUCTIVE", "FLUSTERED"]);
});

test("a change of subject ends it, whether the operator says so or Claude notices", () => {
  const { engine, say } = setUp();
  expect([say("good girl"), say("anyway, back to work"), say("open the notes")]).toEqual(["SEDUCTIVE", "FLUSTERED", "TSUNDERE"]);
  expect([say("good girl"), say("my father is ill", () => engine.tagged("TSUNDERE")), say("open the notes")]).toEqual(["SEDUCTIVE", "FLUSTERED", "TSUNDERE"]);
});

test("a failed command ends it", () => {
  const { engine, say } = setUp();
  engine.begin("good girl");
  engine.end("failed");
  expect(engine.message.mood).toBe("ANNOYED");
  expect(say("try that")).toBe("FLUSTERED");
});

test("only the operator can bring it on, and Claude cannot tag it away at once", () => {
  const { engine, say } = setUp();
  expect(say("hello there", () => engine.tagged("SEDUCTIVE"))).toBe("TSUNDERE");
  expect(say("good girl", () => engine.tagged("PROUD"))).toBe("SEDUCTIVE");
});

test.each(["thanks", "Thank you!", "you're amazing", "you’re the best", "I love you", "great job"])("'%s' flusters her", (text) => {
  expect(setUp().say(text)).toBe("FLUSTERED");
});
test.each([
  "no thanks",
  "what's your best guess",
  "I'd love you to look at this",
  "find me a good job market report",
  "rename every file in the photos folder to its date, thanks",
])("'%s' does not", (text) => {
  expect(setUp().say(text)).toBe("TSUNDERE");
});

test("a failing command annoys her and a passing check makes her proud", () => {
  const { engine } = setUp();
  engine.begin("run the checks");
  shell(engine, "npm test", true);
  expect(engine.message.mood).toBe("ANNOYED");
  shell(engine, "npm test", false);
  expect(engine.message.mood).toBe("PROUD");
  engine.begin("look around");
  shell(engine, "ls", false);
  expect(engine.message.mood).toBe("TSUNDERE");
});

test("she holds a stopped command against you once, and notices repeats", () => {
  const { engine, say } = setUp();
  engine.begin("audit the repo now");
  engine.end("cancelled");
  expect(say("audit the docs now")).toBe("ANNOYED");
  expect(say("open the notes")).toBe("TSUNDERE");
  expect(say("open the notes")).toBe("ANNOYED");
});

test("TACTICAL has no moods, at once and after a restart", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "edith-mood-"));
  const file = path.join(dir, "persona.json");
  const engine = new MoodEngine(() => {}, file);
  engine.begin("good girl");
  engine.setPersona("TACTICAL");
  expect(engine.message).toMatchObject({ mood: "TSUNDERE", persona: "TACTICAL" });
  expect(engine.begin("good girl")).toMatch(/^\[Persona for this reply: TACTICAL/);
  engine.tagged("PROUD");
  engine.end("done");
  expect([engine.message.mood, engine.voice]).toEqual(["TSUNDERE", undefined]);
  expect(new MoodEngine(() => {}, file).persona).toBe("TACTICAL");
  rmSync(dir, { recursive: true });
});

test("reads mood tags split between deltas, before the spoken line, and keeps them out of the answer", () => {
  const reader = new StreamReader("r1");
  const read = (text: string) =>
    reader
      .read(JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } }))
      .filter((event) => event.type !== "brain.delta");
  expect(read("<mood>PRO")).toEqual([]);
  expect(read("UD</mood><hud>Fix")).toEqual([{ type: "mood.tag", mood: "PROUD" }]);
  expect(read("ed.</hud>")).toEqual([{ type: "brain.hud", requestId: "r1", hud: "Fixed." }]);
  reader.read(JSON.stringify({ type: "result", subtype: "success", result: "<mood>PROUD</mood><hud>Fixed.</hud>\n\n```ts\nok\n```" }));
  expect(reader.result!.event).toMatchObject({ hud: "Fixed.", text: "```ts\nok\n```" });
});

test("Claude never reads the name of her usual mood, and the operator never hears it", () => {
  const { engine } = setUp();
  expect(engine.begin("how do you feel")).toContain("SHARP");
  expect(engine.begin("how do you feel again")).not.toMatch(/tsundere/i);
  expect(systemPrompt("Operator")).not.toMatch(/tsundere/i);
  expect([lastMood("<mood>SHARP</mood>"), lastMood("<mood>TSUNDERE</mood>"), lastMood("<mood>sharp<hud>Hi")]).toEqual(Array(3).fill("TSUNDERE"));
  expect(stripMood("<mood>SHARP</mood><hud>My mood is TSUNDERE, and I haven't changed.</hud>")).toBe("<hud>My mood is prickly, and I haven't changed.</hud>");
  expect(stripMood("I'm a bit tsundere, sue me.")).toBe("I'm a bit prickly, sue me.");
  for (const label of ["Mood: ANNOYED. ", "**Mood:** annoyed. ", "(flustered) ", "*proud* ", "[SHARP] "]) {
    expect(stripMood(`<hud>${label}The build broke.</hud>`)).toBe("<hud>The build broke.</hud>");
  }
  expect(stripMood("I'm proud of that one.")).toBe("I'm proud of that one.");
  // Half a tag must stay whole until the rest arrives, and code stays exact.
  for (const text of ["<mood>TSUNDERE", 'mood === "TSUNDERE"', "`TSUNDERE`"]) expect(stripMood(text)).toBe(text);
});
