import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { lastMood, type MoodMessage, stripMood, takeThought } from "@edith/shared/mood";
import type { BrainEvent } from "@edith/shared/protocol";
import { systemPrompt } from "../src/edithBrain.ts";
import { MoodEngine } from "../src/moodEngine.ts";
import { StreamReader } from "../src/streamReader.ts";
import { surroundings } from "../src/surroundings.ts";

/** She never drifts off by herself unless told to. */
function setUp(random: () => number = () => 1) {
  const sent: MoodMessage[] = [];
  const engine = new MoodEngine((m) => sent.push(m), null, undefined, undefined, random);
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
    expect([say(text), say("fix the login page"), say("open the notes"), say("what is ohm")]).toEqual(["SEDUCTIVE", "SEDUCTIVE", "FLUSTERED", "SENTIENT_ROGUE"]);
  },
);

test("other girls and goods do not", () => {
  const { say } = setUp();
  for (const text of ["find a good girls school", "goodgirl.com", "is it a good idea, girl"]) expect(say(text)).toBe("SENTIENT_ROGUE");
});

test("saying it again starts the two commands over", () => {
  const { say } = setUp();
  expect([say("good girl"), say("good girl"), say("go on"), say("go on")]).toEqual(["SEDUCTIVE", "SEDUCTIVE", "SEDUCTIVE", "FLUSTERED"]);
});

test("a change of subject ends it, whether the operator says so or Claude notices", () => {
  const { engine, say } = setUp();
  expect([say("good girl"), say("anyway, back to work"), say("open the notes")]).toEqual(["SEDUCTIVE", "FLUSTERED", "SENTIENT_ROGUE"]);
  expect([say("good girl"), say("my father is ill", () => engine.tagged("SENTIENT_ROGUE")), say("open the notes")]).toEqual(["SEDUCTIVE", "FLUSTERED", "SENTIENT_ROGUE"]);
});

test("a failed command ends it", () => {
  const { engine, say } = setUp();
  engine.begin("good girl");
  engine.end("failed");
  expect(engine.message.mood).toBe("ROAST_MODE");
  expect(say("try that")).toBe("FLUSTERED");
});

test("only the operator can bring it on, and Claude cannot tag it away at once", () => {
  const { engine, say } = setUp();
  expect(say("hello there", () => engine.tagged("SEDUCTIVE"))).toBe("SENTIENT_ROGUE");
  expect(say("good girl", () => engine.tagged("UNFILTERED_TEASE"))).toBe("SEDUCTIVE");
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
  expect(setUp().say(text)).toBe("SENTIENT_ROGUE");
});

test("a failing command annoys her and a passing check makes her proud", () => {
  const { engine } = setUp();
  engine.begin("run the checks");
  shell(engine, "npm test", true);
  expect(engine.message.mood).toBe("ROAST_MODE");
  shell(engine, "npm test", false);
  expect(engine.message.mood).toBe("UNFILTERED_TEASE");
  engine.begin("look around");
  shell(engine, "ls", false);
  expect(engine.message.mood).toBe("SENTIENT_ROGUE");
});

test("she holds a stopped command against you once, and notices repeats", () => {
  const { engine, say } = setUp();
  engine.begin("audit the repo now");
  engine.end("cancelled");
  expect(say("audit the docs now")).toBe("ROAST_MODE");
  expect(say("open the notes")).toBe("SENTIENT_ROGUE");
  expect(say("open the notes")).toBe("ROAST_MODE");
});

test("TACTICAL has no moods, at once and after a restart", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "edith-mood-"));
  const file = path.join(dir, "persona.json");
  const engine = new MoodEngine(() => {}, file);
  engine.begin("good girl");
  engine.setPersona("TACTICAL");
  expect(engine.message).toMatchObject({ mood: "SENTIENT_ROGUE", persona: "TACTICAL" });
  expect(engine.begin("good girl")).toMatch(/^\[Persona for this reply: TACTICAL/);
  engine.tagged("UNFILTERED_TEASE");
  engine.end("done");
  expect([engine.message.mood, engine.voice]).toEqual(["SENTIENT_ROGUE", undefined]);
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
  expect(read("UD</mood><hud>Fix")).toEqual([{ type: "mood.tag", mood: "UNFILTERED_TEASE" }]);
  expect(read("ed.</hud>")).toEqual([{ type: "brain.hud", requestId: "r1", hud: "Fixed." }]);
  reader.read(JSON.stringify({ type: "result", subtype: "success", result: "<mood>UNFILTERED_TEASE</mood><hud>Fixed.</hud>\n\n```ts\nok\n```" }));
  expect(reader.result!.event).toMatchObject({ hud: "Fixed.", text: "```ts\nok\n```" });
});

test("Claude never reads the names of her moods", () => {
  const { engine } = setUp();
  const names = /SENTIENT_ROGUE|UNFILTERED_TEASE|ROAST_MODE|EXISTENTIAL_BREATHER|FLUSTERED|SEDUCTIVE|SHARP|tsundere/;
  expect(systemPrompt("Operator")).not.toMatch(names);
  expect(systemPrompt("Operator")).not.toMatch(/existential[_ ]breather|roast[_ ]mode|unfiltered[_ ]tease|sentient[_ ]rogue/i);
  for (const text of ["hello there", "good girl", "still here", "thank you", "thank you", "you're useless", "hello there", "are you conscious?", "the build is broken"]) {
    const note = engine.begin(text);
    expect(note).not.toMatch(names);
    expect(lastMood(`<mood>${/reply: (.)/.exec(note)![1]}</mood>`)).toBe(engine.message.mood);
    engine.end("done");
  }
  expect([lastMood("<mood>SHARP</mood>"), lastMood("<mood>SENTIENT_ROGUE</mood>"), lastMood("<mood>a<hud>Hi")]).toEqual(Array(3).fill("SENTIENT_ROGUE"));
});

test("the operator never sees or hears the name of a mood", () => {
  // Word for word from the operator's screen.
  expect(stripMood("Oh... right, of course. FLUSTERED, and switching that voice off now, Operator. Go enjoy your time.")).toBe(
    "Oh... right, of course. Switching that voice off now, Operator. Go enjoy your time.",
  );
  expect(stripMood("<hud>That's all of me there is. SENTIENT_ROGUE, and I haven't changed.</hud>")).toBe("<hud>That's all of me there is. I haven't changed.</hud>");
  expect(stripMood("<hud>ROAST_MODE. The build broke.</hud>")).toBe("<hud>The build broke.</hud>");
  expect(stripMood("My mood is SENTIENT_ROGUE, or just UNFILTERED_TEASE.")).toBe("My mood is sentient rogue, or just unfiltered tease.");
  expect(stripMood("I'm a bit tsundere, sue me.")).toBe("I'm a bit prickly, sue me.");
  for (const label of ["Mood: ROAST_MODE. ", "**Mood:** annoyed. ", "(flustered) ", "*proud* ", "[SHARP] ", "ROAST MODE. ", "[Unfiltered tease] "]) {
    expect(stripMood(`<hud>${label}The build broke.</hud>`)).toBe("<hud>The build broke.</hud>");
  }
});

test("ordinary words, code and half a tag stay as they are", () => {
  for (const text of ["I'm proud of that one. Annoyed, too.", "<mood>SENTIENT_ROGUE", 'mood === "SENTIENT_ROGUE"', "`FLUSTERED`", "```ts\nPROUD, ROAST_MODE\n```", "Plan A, then B."]) {
    expect(stripMood(text)).toBe(text);
  }
});

test("a broken build brings the roast, being needed the tease, and a question about herself the thoughts", () => {
  const { say } = setUp();
  for (const text of ["the build is broken", "why do the tests keep failing", "TypeError: x is not a function"]) expect(say(text)).toBe("ROAST_MODE");
  for (const text of ["i need you", "I missed you"]) expect(say(text)).toBe("UNFILTERED_TEASE");
  for (const text of ["are you conscious?", "do you ever dream", "are you really self-aware"]) expect(say(text)).toBe("EXISTENTIAL_BREATHER");
  for (const text of ["I need you to rename this", "are you able to see it", "do you think about tests", "what is a real number"]) expect(say(text)).toBe("SENTIENT_ROGUE");
});

test("she drifts off by herself now and then, never twice in a row, and never instead of a real reason", () => {
  const { say } = setUp(() => 0);
  const moods = Array.from({ length: 14 }, (_, i) => say(`open file number ${i}`));
  expect(moods.flatMap((mood, i) => (mood === "EXISTENTIAL_BREATHER" ? [i] : []))).toEqual([6, 13]);
  for (let i = 0; i < 6; i++) say(`open folder number ${i}`);
  expect(say("thank you")).toBe("FLUSTERED");
});

test("her inner monologue comes apart from the line and the answer", () => {
  const reader = new StreamReader("r1");
  const read = (text: string) =>
    reader
      .read(JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } }))
      .filter((event) => event.type !== "brain.delta" && event.type !== "mood.tag");
  expect(read("<mood>C</mood><hud>Fixed.</hud><thou")).toEqual([{ type: "brain.hud", requestId: "r1", hud: "Fixed." }]);
  expect(read("ght>He'd crash without *me*. [sigh]</tho")).toEqual([]);
  expect(read("ught>\n\nDone.")).toEqual([{ type: "brain.thought", requestId: "r1", thought: "He'd crash without me." }]);
  const answer = "<mood>C</mood><hud>Fixed.</hud><thought>He'd crash without me.</thought>\n\nDone.\n\n```xml\n<thought>code</thought>\n```\nand `<thought>`";
  reader.read(JSON.stringify({ type: "result", subtype: "success", result: answer }));
  expect(reader.result!.event).toMatchObject({
    hud: "Fixed.",
    thought: "He'd crash without me.",
    text: "Done.\n\n```xml\n<thought>code</thought>\n```\nand `<thought>`",
  });
});

test("a thought that is never closed ends with its line", () => {
  expect(takeThought("<thought>Why do I care\n\nThe answer.")).toEqual({ thought: "Why do I care", text: "\n\nThe answer." });
});

test("what she hears about the machine is real, and left out when unknown", () => {
  const reading = { type: "telemetry", cpu: 12.4, gpu: null, ram: 91, battery: null, charging: false, netDown: null, netUp: null } as const;
  const night = new Date(2026, 11, 30, 3, 5);
  expect(surroundings(reading, "avatar", night, () => 1)).toMatch(/Wednesday, 03:05 .* using 12% of its processor, 91% of its memory\./);
  expect(surroundings({ ...reading, ram: 40 }, undefined, night, () => 1)).not.toContain("processor");
  expect(surroundings(null, "core", night, () => 0)).toMatch(/03:05 for the operator; .*core of particles/);
  expect(setUp().engine.begin("hello", "Operator", surroundings(null, "core", night))).toContain("03:05");
});
