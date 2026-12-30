import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test } from "vitest";
import { WebSocket } from "ws";
import type { CoreServerMessage } from "@edith/shared/protocol";
import type { LaunchExtension } from "../src/edithBrain.ts";
import type { ServerModule } from "../src/modules.ts";
import { type RunningServer, startServer } from "../src/server.ts";
import { pruneFrames } from "../src/visionFrames.ts";

const fake = fileURLToPath(new URL("./fixtures/fake-claude.js", import.meta.url));
const SESSION = "22222222-2222-4222-8222-222222222222";
const port = 18787;
const clientPort = 15173;
const origin = `http://127.0.0.1:${clientPort}`;

let dir: string;
let server: RunningServer | null = null;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "edith-"));
  process.env.FAKE_CLAUDE_LOG = path.join(dir, "log");
});
afterEach(async () => {
  await server?.close();
  server = null;
  for (const name of ["FAKE_CLAUDE", "FAKE_CLAUDE_LOG", "ANTHROPIC_API_KEY", "CLAUDE_CODE_USE_BEDROCK"]) {
    delete process.env[name];
  }
  // Windows locks the folder until a child that was working in it has fully exited.
  // rmSync gave up at once there, in spite of maxRetries.
  await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

async function start(scenario = "ok", claudeBin = fake, modules: ServerModule[] = []) {
  process.env.FAKE_CLAUDE = scenario;
  server = await startServer({ port, clientPort, operatorName: "Peter", workdir: dir, conversationFile: path.join(dir, "conversation.json"), claudeBin, vaultPath: dir, protocolsFile: path.join(dir, "protocols.json") }, modules);
  return connect();
}

async function connect() {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin });
  const received: CoreServerMessage[] = [];
  let wake = () => {};
  ws.on("message", (data) => {
    received.push(JSON.parse(data.toString()));
    wake();
  });
  await new Promise((resolve, reject) => ws.once("open", resolve).once("error", reject));
  return {
    received,
    send: (message: unknown) => ws.send(JSON.stringify(message)),
    async until<T extends CoreServerMessage>(match: (m: CoreServerMessage) => m is T): Promise<T> {
      for (;;) {
        const found = received.find(match);
        if (found) return found;
        await new Promise<void>((resolve) => (wake = resolve));
      }
    },
  };
}

type Of<K extends CoreServerMessage["type"]> = Extract<CoreServerMessage, { type: K }>;
const is =
  <K extends CoreServerMessage["type"]>(type: K) =>
  (m: CoreServerMessage): m is Of<K> =>
    m.type === type;
const spawned = () => JSON.parse(readFileSync(process.env.FAKE_CLAUDE_LOG!, "utf8").trim().split("\n").at(-1)!);

test("streams a prompt back over the WebSocket", async () => {
  const hud = await start();
  hud.send({ type: "brain.prompt", requestId: "r1", text: "scan this" });
  const result = await hud.until(is("brain.result"));

  expect(result).toMatchObject({ requestId: "r1", hud: "Scan complete.", text: "You said scan this" });
  const types = hud.received.map((m) => m.type).filter((type) => type.startsWith("brain."));
  expect(types).toEqual([
    "brain.start", "brain.route", "brain.session", "brain.tool", "brain.toolResult",
    "brain.delta", "brain.delta", "brain.hud", "brain.delta", "brain.timing", "brain.result",
  ]);
  expect(hud.received.find(is("brain.tool"))).toMatchObject({ name: "Read", target: "a.txt" });
});

test("starts claude with the right arguments and no credentials", async () => {
  process.env.ANTHROPIC_API_KEY = "sk-secret";
  process.env.CLAUDE_CODE_USE_BEDROCK = "1";
  const hud = await start();
  hud.send({ type: "brain.prompt", requestId: "r1", text: "scan this" });
  await hud.until(is("brain.result"));

  const { args, env } = spawned();
  expect(args).not.toContain("--bare");
  expect(args).not.toContain("scan this");
  expect(args[args.indexOf("--allowed-tools") + 1]).toBe("WebSearch");
  expect(env).not.toHaveProperty("ANTHROPIC_API_KEY");
  expect(env).not.toHaveProperty("CLAUDE_CODE_USE_BEDROCK");
});

test("has claude read the current instructions in an old conversation too", async () => {
  const hud = await start();
  hud.send({ type: "brain.prompt", requestId: "r1", text: "hi", sessionId: SESSION });
  await hud.until(is("brain.result"));
  const { args } = spawned();
  expect(args[args.indexOf("--system-prompt-snapshot") + 1]).toBe("off");
});

test("opts out of bare mode when the CLI offers a way", async () => {
  const hud = await start("no-bare");
  hud.send({ type: "brain.prompt", requestId: "r1", text: "hi" });
  await hud.until(is("brain.result"));
  expect(spawned().args).toContain("--no-bare");
});

test("keeps one conversation, also after a restart, until asked for a new one", async () => {
  const hud = await start();
  hud.send({ type: "brain.prompt", requestId: "r1", text: "hi", sessionId: SESSION, continueLatest: true });
  expect((await hud.until(is("brain.result"))).sessionId).toBe(SESSION);
  expect(spawned().args.slice(-2)).toEqual(["--resume", SESSION]);

  await server!.close();
  const again = await start();
  again.send({ type: "brain.prompt", requestId: "r2", text: "hi", continueLatest: true });
  await again.until(is("brain.result"));
  expect(spawned().args.slice(-2)).toEqual(["--resume", SESSION]);

  again.received.length = 0;
  again.send({ type: "brain.prompt", requestId: "r3", text: "hi" });
  await again.until(is("brain.result"));
  expect(spawned().args).not.toContain("--resume");
  expect(spawned().args).not.toContain("--continue");
});

test("passes the model picked on the HUD to claude", async () => {
  process.env.CLAUDE_CODE_EFFORT_LEVEL = "max";
  const hud = await start();
  hud.send({ type: "brain.prompt", requestId: "r1", text: "fix the bug", tier: "FAST" });
  await hud.until(is("brain.result"));
  delete process.env.CLAUDE_CODE_EFFORT_LEVEL;
  const { args, env } = spawned();
  expect(args[args.indexOf("--model") + 1]).toBe("claude-haiku-5-5");
  expect(args[args.indexOf("--effort") + 1]).toBe("low");
  expect(env.CLAUDE_CODE_EFFORT_LEVEL).toBe("low");

  hud.send({ type: "brain.prompt", requestId: "r2", text: "hi", tier: "toString" });
  expect((await hud.until(is("error"))).message).toContain("tier must be");
});

test("rejects a session id that is really an option", async () => {
  const hud = await start();
  hud.send({ type: "brain.prompt", requestId: "r1", text: "hi", sessionId: "--bare" });
  expect((await hud.until(is("brain.error"))).code).toBe("bad_request");
});

test("sends a vision frame with the prompt", async () => {
  const hud = await start();
  const frame = { mediaType: "image/jpeg", data: "aGVsbG8=" };
  hud.send({ type: "brain.prompt", requestId: "r1", text: "look at this", frame });
  await hud.until(is("brain.result"));

  const { args, prompt } = spawned();
  const file = /\]\n\nInspect the image at "(.+)" using your Read tool, then answer:\nlook at this$/.exec(prompt)![1]!;
  expect(readFileSync(file, "utf8")).toBe("hello");
  expect(args[args.indexOf("--add-dir") + 1]).toBe(path.dirname(file));
  pruneFrames(undefined, Date.now() + 6 * 60_000);
  expect(existsSync(file)).toBe(false);
});

test("refuses a frame that is not an image in base64", async () => {
  const hud = await start();
  for (const frame of [{ mediaType: "text/html", data: "aGk=" }, { mediaType: "image/png", data: "data:image/png;base64,aGk=" }]) {
    hud.received.length = 0;
    hud.send({ type: "brain.prompt", requestId: "r1", text: "hi", frame });
    expect((await hud.until(is("error"))).message).toContain("vision frame");
  }
});

test("reports a logged-out CLI and refuses prompts", async () => {
  const hud = await start("logged-out");
  const { status } = await hud.until(
    (m): m is Of<"hello" | "status"> => "status" in m && m.status.state === "logged_out",
  );
  expect(status.banner).toContain("RUN 'claude' IN TERMINAL");
  hud.send({ type: "brain.prompt", requestId: "r1", text: "hi" });
  expect((await hud.until(is("brain.error"))).code).toBe("not_ready");
});

test("reports a missing CLI", async () => {
  const hud = await start("ok", path.join(dir, "nothing"));
  // The check can finish before this HUD connects, so the state may already be in "hello".
  await hud.until((m): m is Of<"hello" | "status"> => "status" in m && m.status.state === "cli_missing");
});

test("stops a run that would use an API key", async () => {
  const hud = await start("api-key");
  hud.send({ type: "brain.prompt", requestId: "r1", text: "hi" });
  expect((await hud.until(is("brain.error"))).code).toBe("wrong_auth");
});

test("explains a login that claude -p ignores", async () => {
  const hud = await start("rejected");
  hud.send({ type: "brain.prompt", requestId: "r1", text: "hi" });
  expect((await hud.until(is("brain.error"))).code).toBe("bare_mode");
});

test("runs one command at a time and cancels it", async () => {
  const hud = await start("hang");
  hud.send({ type: "brain.prompt", requestId: "r1", text: "hi" });
  await hud.until(is("brain.session"));
  hud.send({ type: "brain.prompt", requestId: "r2", text: "hi" });
  expect(await hud.until(is("brain.error"))).toMatchObject({ requestId: "r2", code: "busy" });

  hud.received.length = 0;
  hud.send({ type: "brain.cancel", requestId: "r1" });
  expect(await hud.until(is("brain.error"))).toMatchObject({ requestId: "r1", code: "cancelled" });
});

test("only lets the HUD page connect", async () => {
  await start();
  const open = (options: object) =>
    new Promise((resolve) => {
      new WebSocket(`ws://127.0.0.1:${port}/ws`, options)
        .once("open", () => resolve("open"))
        .once("error", () => resolve("refused"));
    });
  expect(await open({ origin: "https://evil.example" })).toBe("refused");
  expect(await open({})).toBe("refused");
  expect(await open({ origin, headers: { host: "evil.example" } })).toBe("refused");
});

test("only answers requests for this machine", async () => {
  await start();
  const get = (headers: Record<string, string>) =>
    new Promise((resolve, reject) => {
      request({ host: "127.0.0.1", port, path: "/api/status", headers }, (res) => {
        res.resume();
        resolve(res.statusCode);
      })
        .on("error", reject)
        .end();
    });
  expect(await get({})).toBe(200);
  expect(await get({ host: "evil.example" })).toBe(403);
  expect(await get({ origin: "https://evil.example" })).toBe(403);
});

const extended = (extension: LaunchExtension): ServerModule[] => [({ brain }) => brain.extendLaunch(extension)];

test("stops a run that a module does not verify", async () => {
  let launches = 0;
  const exits: number[] = [];
  const hud = await start("ok", fake, extended(() => {
    const id = launches++;
    return { verify: () => "gate missing", onExit: () => void exits.push(id) };
  }));
  hud.send({ type: "brain.prompt", requestId: "r1", text: "scan this" });
  expect(await hud.until(is("brain.error"))).toMatchObject({ code: "failed", message: "gate missing" });
  expect(hud.received.some(is("brain.tool"))).toBe(false);
  // Processes that were only kept ready can have left too, but each one just once.
  expect(exits).not.toEqual([]);
  expect(new Set(exits).size).toBe(exits.length);
});

test("refuses the prompt when a module cannot extend the launch", async () => {
  const hud = await start("ok", fake, extended(({ cliVersion }) => {
    throw new Error(`too old: ${cliVersion}`);
  }));
  hud.send({ type: "brain.prompt", requestId: "r1", text: "scan this" });
  expect(await hud.until(is("brain.error"))).toMatchObject({ code: "not_ready", message: "too old: 2.1.358" });
});

test("sends the mood before Claude starts, tells Claude, and settles it afterwards", async () => {
  const hud = await start();
  hud.send({ type: "brain.prompt", requestId: "r1", text: "good girl" });
  const result = await hud.until(is("brain.result"));
  expect(result).toMatchObject({ mood: "SEDUCTIVE" });
  expect(spawned().prompt).toMatch(/^\[Mood tag for this reply: E[^]*\]\n\ngood girl$/);
  const types = hud.received.map((m) => (m.type === "edith:mood" ? m.mood : m.type));
  expect(types.indexOf("SEDUCTIVE")).toBeLessThan(types.indexOf("brain.start"));
  expect(types.indexOf("SEDUCTIVE")).toBeGreaterThan(-1);
});

test("turns the personality off for every HUD", async () => {
  const hud = await start();
  const other = await connect();
  hud.send({ type: "persona.set", persona: "TACTICAL" });
  await other.until((m): m is Of<"edith:mood"> => m.type === "edith:mood" && m.persona === "TACTICAL");
  hud.send({ type: "brain.prompt", requestId: "r1", text: "good girl" });
  expect((await hud.until(is("brain.result"))).mood).toBeUndefined();
  expect(spawned().prompt).toContain("Persona for this reply: TACTICAL");
});

test("sends her inner monologue apart, and only with the personality on", async () => {
  const hud = await start();
  hud.send({ type: "brain.prompt", requestId: "r1", text: "muse", body: "avatar" });
  expect(await hud.until(is("brain.result"))).toMatchObject({ hud: "Scan complete.", thought: "He'd be lost.", text: "You said muse" });
  expect(hud.received.find(is("brain.thought"))).toMatchObject({ thought: "He'd be lost." });
  hud.send({ type: "persona.set", persona: "TACTICAL" });
  hud.received.length = 0;
  hud.send({ type: "brain.prompt", requestId: "r2", text: "muse" });
  const quiet = await hud.until((m): m is Of<"brain.result"> => m.type === "brain.result" && m.requestId === "r2");
  expect(quiet).toMatchObject({ hud: "Scan complete.", text: "You said muse" });
  expect(quiet.thought).toBeUndefined();
  expect(hud.received.some(is("brain.thought"))).toBe(false);
});

test("leaves Claude Code's own slash commands alone", async () => {
  const hud = await start();
  hud.send({ type: "brain.prompt", requestId: "r1", text: "/compact" });
  await hud.until(is("brain.result"));
  expect(spawned().prompt).toBe("/compact");
});

test("remembers what she is told, knows it in the next command, and plays a character on request", async () => {
  const hud = await start();
  hud.send({ type: "brain.prompt", requestId: "r1", text: "I like tea" });
  expect((await hud.until(is("brain.result"))).text).toBe("You said I like tea");
  expect(hud.received).toContainEqual({ type: "mind.note", kind: "remembered", text: "Likes tea" });

  await server!.close();
  const again = await start();
  again.send({ type: "brain.prompt", requestId: "r2", text: "Talk like a noir detective", continueLatest: true });
  await again.until(is("brain.result"));
  const { args, prompt } = spawned();
  const instructions = args[args.indexOf("--append-system-prompt") + 1];
  expect(instructions).toContain('"Likes tea"');
  expect(instructions).toContain("You are a tired detective");
  expect(prompt).toContain("Character for this reply: Noir detective.]");
  expect(again.received).toContainEqual(expect.objectContaining({ type: "mind.update", character: "noir-detective" }));
});
