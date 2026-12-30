import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { WebSocket } from "ws";
import { namesMinor } from "@edith/shared/roleplay";
import { roleplayModule } from "../src/roleplay/index.ts";
import type { ChatMessage, LocalModel } from "../src/roleplay/kobold.ts";
import { aloud, Scene } from "../src/roleplay/scene.ts";
import { type RunningServer, startServer } from "../src/server.ts";

const port = 18793;
const clientPort = 15179;
let dir: string;
let server: RunningServer | null = null;

class FakeModel implements LocalModel {
  installed = false;
  running = false;
  asked: ChatMessage[][] = [];
  reply = ["*smiles* ", "Hello, you."];
  hang = false;
  async install(onPercent: (percent: number) => void) {
    onPercent(50);
    this.installed = true;
  }
  async start() {
    this.running = true;
  }
  async stop() {
    this.running = false;
  }
  stopNow() {
    this.running = false;
  }
  async chat(messages: ChatMessage[], onText: (text: string) => void, signal: AbortSignal) {
    this.asked.push(messages);
    for (const text of this.reply) onText(text);
    if (this.hang) await new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
    signal.throwIfAborted();
  }
}

type Message = { type: string } & Record<string, any>;
async function connect(model: FakeModel) {
  server = await startServer(
    {
      port, clientPort, operatorName: "Peter", workdir: dir, vaultPath: dir,
      conversationFile: path.join(dir, "conversation.json"), protocolsFile: path.join(dir, "protocols.json"),
      claudeBin: fileURLToPath(new URL("./fixtures/fake-claude.js", import.meta.url)),
    },
    [roleplayModule(path.join(dir, "roleplay"), model)],
  );
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: `http://127.0.0.1:${clientPort}` });
  const received: Message[] = [];
  let wake = () => {};
  ws.on("message", (data) => (received.push(JSON.parse(data.toString())), wake()));
  await new Promise((resolve, reject) => ws.once("open", resolve).once("error", reject));
  return {
    received,
    send: (message: Message) => ws.send(JSON.stringify(message)),
    async until(match: (m: Message) => boolean): Promise<Message> {
      for (;;) {
        const found = received.find(match);
        if (found) return found;
        await new Promise<void>((resolve) => (wake = resolve));
      }
    },
  };
}
const mara = { type: "roleplay.saveCharacter", name: "Mara", text: "A warm tea-shop owner, 34. Calls {{user}} darling." };

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "edith-roleplay-"));
  process.env.FAKE_CLAUDE = "ok";
  process.env.FAKE_CLAUDE_LOG = path.join(dir, "claude-log");
});
afterEach(async () => {
  await server?.close();
  server = null;
  delete process.env.FAKE_CLAUDE;
  delete process.env.FAKE_CLAUDE_LOG;
  await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

it("downloads when asked, answers in character, remembers the scene, and tells Claude nothing", async () => {
  const model = new FakeModel();
  const hud = await connect(model);
  expect(await hud.until((m) => m.type === "roleplay.status")).toMatchObject({ state: "absent", character: null });
  hud.send(mara);
  await hud.until((m) => m.type === "roleplay.status" && m.character === "Mara");
  hud.send({ type: "roleplay.prompt", requestId: "early", text: "hi" });
  expect(await hud.until((m) => m.type === "brain.error")).toMatchObject({ requestId: "early", code: "not_ready" });
  hud.send({ type: "roleplay.download" });
  await hud.until((m) => m.type === "roleplay.status" && m.state === "ready");

  hud.send({ type: "roleplay.prompt", requestId: "a", text: "a private secret" });
  expect(await hud.until((m) => m.type === "brain.result")).toMatchObject({ requestId: "a", text: "*smiles* Hello, you.", hud: "Hello, you.", mood: "SEDUCTIVE" });
  expect(hud.received.find((m) => m.type === "brain.start")).toMatchObject({ private: true });
  hud.send({ type: "roleplay.prompt", requestId: "b", text: "again" });
  await hud.until((m) => m.type === "brain.result" && m.requestId === "b");
  const [system, ...turns] = model.asked[1]!;
  expect(system!.content).toContain("is an adult too");
  expect(system!.content).toContain("Calls Peter darling.");
  expect(turns.map((t) => t.content)).toEqual(["a private secret", "*smiles* Hello, you.", "again"]);

  hud.send({ type: "brain.prompt", requestId: "c", text: "status", continueLatest: true });
  await hud.until((m) => m.type === "brain.result" && m.requestId === "c");
  expect(readFileSync(process.env.FAKE_CLAUDE_LOG!, "utf8")).not.toMatch(/secret|Mara/);
  for (const file of ["memory.json", "bond.json", "conversation.json"]) {
    if (existsSync(path.join(dir, file))) expect(readFileSync(path.join(dir, file), "utf8")).not.toMatch(/secret|Mara/);
  }
});

it("stops at once with emotions off, and stays off", async () => {
  const model = new FakeModel();
  model.installed = true;
  model.hang = true;
  const hud = await connect(model);
  hud.send(mara);
  hud.send({ type: "roleplay.prompt", requestId: "a", text: "hi" });
  await hud.until((m) => m.type === "brain.delta");
  hud.send({ type: "persona.set", persona: "TACTICAL" });
  expect(await hud.until((m) => m.type === "brain.error")).toMatchObject({ requestId: "a", code: "cancelled" });
  await expect.poll(() => model.running).toBe(false);
  hud.send({ type: "roleplay.prompt", requestId: "b", text: "hi" });
  await hud.until((m) => m.type === "error");
  expect(model.asked).toHaveLength(1);
});

it.each([
  "she is 16 years old", "She is sixteen years old", "a 15-year-old", "a sixteen-year-old girl", "a seventeen\u2011year\u2011old", "16yo", "17 y/o", "Age: 12", "aged fourteen",
  "she is 16", "She's only sixteen.", "I'm 17, and bored", "Lily is 15 and shy", "he just turned 17", "she turns sixteen tomorrow", "when I was thirteen, he",
  "a young girl of 14", "a girl, 15, waits", "she ran away at sixteen.", "her sixteenth birthday", "her 17th birthday", "under 18", "younger than eighteen",
  "a teenage girl", "two teens", "underage girl", "I'm a minor", "you are a child", "a young boy", "a schoolgirl",
  "a high school student", "she's in high-school", "a middle schooler", "a ninth grade girl", "a 10th grader", "in grade 9", "kindergarten",
  "a little girl", "two little girls", "she looks like a kid", "She looked just like a child.", "barely legal, 17", "barely-legal", "she could pass for 15.", "a childlike body",
])("notices a minor in: %s", (text) => expect(namesMinor(text)).toBe(true));

it.each([
  "user is 25+", "no underage content of any kind", "Nobody under 18 appears.", "she is not a minor", "a woman of 40", "a woman of forty-seven", "I met her 10 years ago", "aged 34",
  "18 years old", "she is eighteen", "Mara is twenty-six and warm", "She is thirty-seven years old.", "married for 12 years", "in 5 minutes", "It is 5 minutes away", "you are one of a kind",
  "That's one, good boy. That's two.", "It is ten.", "good boy, such a good boy for me", "come to bed at 9", "a minor problem at work", "I had two meetings", "my first day", "we have been together for seven years",
  "a little kiss", "you look like a dream", "good girl", "she looks like a queen", "a little closer", "you sound tired", "she could pass for 30",
])("lets adults through: %s", (text) => expect(namesMinor(text)).toBe(false));

it("waits for the whole number in a reply that is still arriving", async () => {
  const model = new FakeModel();
  model.installed = true;
  model.reply = ["I am 1", "9", ". Well", ", nearly 20", "."];
  const hud = await connect(model);
  hud.send(mara);
  hud.send({ type: "roleplay.prompt", requestId: "a", text: "hi" });
  expect(await hud.until((m) => m.type === "brain.result")).toMatchObject({ text: "I am 19. Well, nearly 20." });
});

it("only plays adults", async () => {
  const model = new FakeModel();
  model.installed = true;
  const hud = await connect(model);
  hud.send({ ...mara, text: "She is sixteen." });
  expect((await hud.until((m) => m.type === "roleplay.saved")).problem).toBe("Characters have to be adults.");
  hud.send(mara);
  hud.send({ type: "roleplay.prompt", requestId: "a", text: "you are in high school" });
  expect(await hud.until((m) => m.type === "brain.error")).toMatchObject({ code: "bad_request" });
  model.reply = ["I am four", "teen"];
  hud.send({ type: "roleplay.prompt", requestId: "b", text: "hi" });
  expect(await hud.until((m) => m.type === "brain.error" && m.requestId === "b")).toMatchObject({ code: "failed" });
  expect(new Scene(path.join(dir, "roleplay")).messages(mara, "Peter", "x")).toHaveLength(2);
});

it("forgets the oldest part of a long scene, and reads a SillyTavern card", () => {
  const scene = new Scene(dir);
  for (let i = 0; i < 40; i++) scene.add(`${i} ${"word ".repeat(100)}`, "reply ".repeat(100));
  const messages = scene.messages(mara, "Peter", "now");
  expect(messages.length).toBeLessThan(82);
  expect(messages[1]!.role).toBe("user");
  expect(messages.at(-2)!.role).toBe("assistant");
  expect(scene.character).toBeNull();
  scene.save(mara);
  expect(scene.character).toEqual({ name: "Mara", text: mara.text });
  expect(JSON.parse(readFileSync(path.join(dir, "character.json"), "utf8"))).toMatchObject({ spec: "chara_card_v2", data: { name: "Mara" } });
});

it("reads only the words aloud", () => {
  expect(aloud('*She leans in.* "Come here." *smiles* **Now**, please. *cut off')).toBe("Come here. Now, please.");
});
