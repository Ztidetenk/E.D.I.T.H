import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, test } from "vitest";
import type { BrainEvent } from "@edith/shared/protocol";
import { Conversation } from "../src/conversation.ts";
import { EdithBrain } from "../src/edithBrain.ts";
import type { LinkMonitor } from "../src/linkMonitor.ts";
import { StreamReader } from "../src/streamReader.ts";
import { pruneFrames } from "../src/visionFrames.ts";

const fake = fileURLToPath(new URL("./fixtures/fake-claude.js", import.meta.url));
const link = {
  claude: { command: process.execPath, prefix: [fake] },
  printArgs: [],
  status: { state: "ready" },
} as unknown as LinkMonitor;

afterEach(() => delete process.env.FAKE_CLAUDE);

function run(scenario: string, limits: { thinking: number; working: number }) {
  process.env.FAKE_CLAUDE = scenario;
  const events: BrainEvent[] = [];
  const brain = new EdithBrain(link, tmpdir(), "Peter", (event) => events.push(event), limits);
  void brain.prompt({ type: "brain.prompt", requestId: "r1", text: "hi" });
  const error = () => events.find((event) => event.type === "brain.error");
  return { brain, events, error };
}

test("stops a run that goes silent", async () => {
  const { error } = run("hang", { thinking: 1000, working: 60_000 });
  await expect.poll(error, { timeout: 4500 }).toMatchObject({ code: "timeout" });
});

test("waits longer while a tool runs or needs confirmation", async () => {
  const { brain, events, error } = run("tool-hang", { thinking: 1000, working: 60_000 });
  await expect.poll(() => events.some((event) => event.type === "brain.tool"), { timeout: 4000 }).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(error()).toBeUndefined();
  brain.stop();
  await expect.poll(error, { timeout: 4000 }).toMatchObject({ code: "cancelled" });
}, 10_000);

test("reports refused tool calls", () => {
  const reader = new StreamReader("r1");
  reader.read(
    JSON.stringify({
      type: "result",
      subtype: "success",
      result: "Done",
      permission_denials: [{ tool_name: "Bash", tool_use_id: "t1", tool_input: { command: "npm i" } }],
    }),
  );
  expect(reader.result!.event.denied).toEqual([{ name: "Bash", target: "npm i" }]);
});

test("deletes frames after 5 minutes", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "edith-frames-"));
  const [old, fresh] = ["vision-1.png", "vision-2.png"].map((name) => path.join(dir, name)) as [string, string];
  for (const file of [old, fresh]) writeFileSync(file, "");
  const past = Date.now() / 1000 - 301;
  utimesSync(old, past, past);
  pruneFrames(dir);
  expect([existsSync(old), existsSync(fresh)]).toEqual([false, true]);
  rmSync(dir, { recursive: true });
});

test("has a process ready for quick prompts, but not for heavy ones", async () => {
  delete process.env.FAKE_CLAUDE;
  const events: BrainEvent[] = [];
  const brain = new EdithBrain(link, tmpdir(), "Peter", (event) => events.push(event));
  const ask = async (requestId: string, tier: "SEARCH" | "HEAVY") => {
    expect(await brain.prompt({ type: "brain.prompt", requestId, text: "hi", tier, continueLatest: true })).toBeNull();
    await expect
      .poll(() => events.some((e) => e.type === "brain.result" && e.requestId === requestId), { timeout: 4000 })
      .toBe(true);
    return events.find((e) => e.type === "brain.timing" && e.requestId === requestId);
  };
  brain.prepare();
  expect(await ask("r1", "SEARCH")).toMatchObject({ line: expect.stringContaining("ready process") });
  // A new one was started for the next prompt.
  expect(await ask("r2", "SEARCH")).toMatchObject({ line: expect.stringContaining("ready process") });
  expect(await ask("r3", "HEAVY")).toMatchObject({ line: expect.stringContaining("new process") });
  brain.stop();
});

test("gives quick prompts the basic tools, and skills to all but the fastest model", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "edith-args-"));
  process.env.FAKE_CLAUDE_LOG = path.join(dir, "log");
  const events: BrainEvent[] = [];
  const brain = new EdithBrain(link, tmpdir(), "Peter", (event) => events.push(event));
  try {
    for (const tier of ["FAST", "SEARCH", "HEAVY"] as const) {
      events.length = 0;
      await brain.prompt({ type: "brain.prompt", requestId: tier, text: "hi", tier });
      await expect.poll(() => events.some((e) => e.type === "brain.result"), { timeout: 4000 }).toBe(true);
    }
    const [fast, search, heavy] = readFileSync(process.env.FAKE_CLAUDE_LOG, "utf8").trim().split("\n").map((line) => JSON.parse(line).args);
    expect(fast).toContain("--strict-mcp-config");
    expect(fast[fast.indexOf("--tools") + 1]).toContain("WebSearch");
    expect(fast[fast.indexOf("--tools") + 1]).not.toContain("Skill");
    expect(search).toContain("--strict-mcp-config");
    expect(search[search.indexOf("--tools") + 1]).toContain("Skill");
    expect(heavy).not.toContain("--strict-mcp-config");
    expect(heavy).not.toContain("--tools");
  } finally {
    brain.stop();
    delete process.env.FAKE_CLAUDE_LOG;
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test("passes on each spoken line as soon as it is complete", () => {
  const reader = new StreamReader("r1");
  const read = (text: string) =>
    reader
      .read(JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } }))
      .filter((event) => event.type === "brain.hud");
  expect(read("<hud>Search")).toEqual([]);
  expect(read("ing.</h")).toEqual([]);
  expect(read("ud> ")).toEqual([{ type: "brain.hud", requestId: "r1", hud: "Searching." }]);
  expect(read("<hud>Barcelona lead.</hud> Table")).toEqual([{ type: "brain.hud", requestId: "r1", hud: "Barcelona lead." }]);
});

test("starts nothing once it has stopped", () => {
  let launches = 0;
  const brain = new EdithBrain(link, tmpdir(), "Peter", () => {});
  brain.extendLaunch(() => {
    launches++;
    return {};
  });
  brain.stop();
  // A login check that was still running reports that Claude is ready.
  brain.prepare();
  expect(launches).toBe(0);
});

test("every model answers in the same conversation, from a ready process where there is one", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "edith-talk-"));
  process.env.FAKE_CLAUDE_LOG = path.join(dir, "log");
  const events: BrainEvent[] = [];
  const brain = new EdithBrain(link, tmpdir(), "Peter", (event) => events.push(event));
  try {
    brain.prepare();
    for (const [requestId, tier] of [["a", "FAST"], ["b", "SEARCH"], ["c", "HEAVY"], ["d", "FAST"]] as const) {
      await brain.prompt({ type: "brain.prompt", requestId, text: "hi", tier, continueLatest: true });
      await expect.poll(() => events.some((e) => e.type === "brain.result" && e.requestId === requestId), { timeout: 4000 }).toBe(true);
    }
    const runs = readFileSync(process.env.FAKE_CLAUDE_LOG, "utf8").trim().split("\n").map((line) => JSON.parse(line).args);
    const session = "11111111-1111-4111-8111-111111111111";
    expect(runs[0]).not.toContain("--resume");
    for (const args of runs.slice(1)) expect(args.slice(-2)).toEqual(["--resume", session]);
    const lines = events.flatMap((e) => (e.type === "brain.timing" ? [/ready|new/.exec(e.line)![0]] : []));
    expect(lines).toEqual(["ready", "ready", "new", "ready"]);
  } finally {
    brain.stop();
    delete process.env.FAKE_CLAUDE_LOG;
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}, 15_000);

test("starts a new conversation when the old one was deleted", async () => {
  process.env.FAKE_CLAUDE = "lost-session";
  const events: BrainEvent[] = [];
  const conversation = new Conversation();
  conversation.set("22222222-2222-4222-8222-222222222222");
  const brain = new EdithBrain(link, tmpdir(), "Peter", (event) => events.push(event), undefined, conversation);
  await brain.prompt({ type: "brain.prompt", requestId: "r1", text: "hi", continueLatest: true });
  await expect.poll(() => events.some((e) => e.type === "brain.result"), { timeout: 4000 }).toBe(true);
  expect(events.some((e) => e.type === "brain.error")).toBe(false);
  expect(conversation.sessionId).toBe("11111111-1111-4111-8111-111111111111");
  brain.stop();
});
