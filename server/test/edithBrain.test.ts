import { mkdtempSync, rmSync, utimesSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, test } from "vitest";
import type { BrainEvent } from "@edith/shared/protocol";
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
