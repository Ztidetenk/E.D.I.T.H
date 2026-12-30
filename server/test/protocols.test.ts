import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test } from "vitest";
import { WebSocket } from "ws";
import { modules } from "../src/modules.ts";
import { describe as summarise, parseProtocols } from "../src/protocols/definition.ts";
import { type RunningServer, startServer } from "../src/server.ts";

const fake = fileURLToPath(new URL("./fixtures/fake-claude.js", import.meta.url));
const port = 18789;
const clientPort = 15175;
/** How long to wait for a message. PowerShell alone can take over 8 seconds to start on a busy Windows machine. */
const PATIENCE = 25_000;

const parse = (...protocols: object[]) => parseProtocols(JSON.stringify({ protocols }));
const basic = { id: "A", name: "Alpha", steps: [{ command: "echo hi" }] };

test("the starter file is valid and holds the four starters", () => {
  const seed = readFileSync(new URL("../seed/protocols.json", import.meta.url), "utf8");
  const { protocols, problems } = parseProtocols(seed);
  expect(problems).toEqual([]);
  expect(protocols.map((p) => p.id)).toEqual(["DEV_WORKSPACE", "REPO_AUDIT", "QUICK_FIX", "SYSTEM_STATUS"]);
  expect(protocols.filter((p) => p.requireConfirmation).map((p) => p.id)).toEqual(["QUICK_FIX"]);
  expect(summarise(protocols[2]!).steps).toEqual(["Deploys a claude drone with a task"]);
});

test("leaves out a protocol with a mistake and keeps the others", () => {
  const { protocols, problems } = parse(
    basic,
    { ...basic, id: "B", name: "Beta", requiresConfirmation: true },
    { ...basic, id: "C", name: "Gamma", requireConfirmation: "true" },
    { ...basic, id: "D", name: "alpha" },
    { ...basic, id: "E", name: "Epsilon", steps: [{ prompt: "hi" }, { command: "ls" }] },
    { ...basic, id: "F", name: "Zeta", steps: [{ drone: "tank" }] },
  );
  expect(protocols.map((p) => p.id)).toEqual(["A"]);
  expect(problems).toHaveLength(5);
  expect(problems[0]).toBe('B has an unknown setting "requiresConfirmation".');
  expect(parseProtocols("{").problems[0]).toContain("not valid JSON");
  expect(parseProtocols("null").problems[0]).toContain('"protocols" list');
});

let dir: string;
let server: RunningServer | null = null;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "edith-protocols-"));
});
afterEach(async () => {
  await server?.close();
  server = null;
  delete process.env.FAKE_CLAUDE;
  delete process.env.ANTHROPIC_API_KEY;
  await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

type Any = Record<string, any>;

/** The real server with every module, a stand-in claude and these protocols. */
async function start(protocols: object[], scenario = "ok") {
  process.env.FAKE_CLAUDE = scenario;
  const protocolsFile = path.join(dir, "protocols.json");
  const save = (list: object[]) => writeFileSync(protocolsFile, JSON.stringify({ protocols: list }));
  save(protocols);
  const allowedFile = path.join(dir, "allowed.json");
  writeFileSync(allowedFile, JSON.stringify({ ask: "risky", rules: [] }));
  server = await startServer(
    { port, clientPort, operatorName: "Peter", workdir: dir, conversationFile: path.join(dir, "conversation.json"), claudeBin: fake, vaultPath: dir, protocolsFile, allowedFile },
    modules,
  );
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: `http://127.0.0.1:${clientPort}` });
  const received: Any[] = [];
  ws.on("message", (data) => received.push(JSON.parse(data.toString())));
  await new Promise((resolve, reject) => ws.once("open", resolve).once("error", reject));
  return {
    save,
    received,
    send: (message: object) => ws.send(JSON.stringify(message)),
    trigger: (id: string) => ws.send(JSON.stringify({ type: "protocol.trigger", id })),
    async next(type: string): Promise<Any> {
      await expect.poll(() => received.some((m) => m.type === type), { timeout: PATIENCE }).toBe(true);
      return received.splice(received.findIndex((m) => m.type === type), 1)[0]!;
    },
  };
}

test("runs commands in the working folder without credentials, and stops at the first failure", async () => {
  process.env.ANTHROPIC_API_KEY = "sk-secret";
  const node = (code: string) => ({ command: `node -e "${code}"` });
  const hud = await start([
    {
      id: "BUILD",
      name: "Build",
      steps: [
        node("console.log(process.cwd().split(/[\\\\/]/).pop(), process.env.ANTHROPIC_API_KEY)"),
        node("console.log('broken'); process.exit(3)"),
        node("require('fs').writeFileSync('late', '')"),
      ],
    },
  ]);
  expect((await hud.next("protocol.list")).protocols).toHaveLength(1);
  hud.trigger("BUILD");
  const result = await hud.next("protocol.finished");
  expect(result).toMatchObject({ outcome: "failed", hud: expect.stringContaining("Build failed.") });
  expect(result.text).toContain(`${path.basename(dir)} undefined`);
  expect(result.text).toContain("broken");
  expect(existsSync(path.join(dir, "late"))).toBe(false);
}, 90_000);

test("asks first when marked, and again for a risky command inside", async () => {
  const file = path.join(dir, "precious");
  writeFileSync(file, "");
  const hud = await start([{ id: "WIPE", name: "Wipe", requireConfirmation: true, steps: [{ command: "rm precious" }] }]);
  const answer = async (decision: string) => {
    const { confirmation } = await hud.next("gate.pending");
    hud.send({ type: "gate.answer", id: confirmation.id, decision, via: "click" });
    return confirmation.action;
  };

  hud.trigger("WIPE");
  expect(await answer("abort")).toBe("Wipe protocol");
  expect(await hud.next("protocol.finished")).toMatchObject({ outcome: "aborted", hud: null });

  hud.trigger("WIPE");
  expect(await answer("confirm")).toBe("Wipe protocol");
  expect(await answer("abort")).toBe("rm precious");
  expect((await hud.next("protocol.finished")).outcome).toBe("aborted");
  expect(existsSync(file)).toBe(true);

  hud.trigger("WIPE");
  await answer("confirm");
  await answer("confirm");
  expect((await hud.next("protocol.finished")).outcome).toBe("done");
  expect(existsSync(file)).toBe(false);
}, 90_000);

test("obeys a confirmation flag that was added a moment ago", async () => {
  const hud = await start([basic]);
  await hud.next("protocol.list");
  hud.save([{ ...basic, requireConfirmation: true }]);
  hud.trigger("A");
  expect((await hud.next("gate.pending")).confirmation.action).toBe("Alpha protocol");
});

test("runs one protocol at a time and stops a running one", async () => {
  const hud = await start([{ id: "LONG", name: "Long", steps: [{ command: 'node -e "setInterval(() => {}, 1000)"' }] }, basic]);
  hud.trigger("LONG");
  hud.trigger("A");
  expect((await hud.next("protocol.refused")).message).toContain("Long protocol is still running");
  hud.send({ type: "protocol.stop" });
  expect(await hud.next("protocol.finished")).toMatchObject({ id: "LONG", outcome: "aborted", message: "Stopped." });
  hud.trigger("A");
  expect(await hud.next("protocol.finished")).toMatchObject({ id: "A", outcome: "done" });
  hud.trigger("NOPE");
  expect((await hud.next("protocol.refused")).message).toContain("no working protocol called NOPE");
}, 90_000);

test("hands a prompt to E.D.I.T.H. and refuses a second one while she works", async () => {
  const hud = await start([{ id: "AUDIT", name: "Audit", steps: [{ prompt: "check it" }] }], "hang");
  hud.trigger("AUDIT");
  expect((await hud.next("brain.start")).prompt).toBe("check it");
  expect(await hud.next("protocol.finished")).toMatchObject({ outcome: "done", message: "Audit started.", hud: null });
  hud.trigger("AUDIT");
  expect((await hud.next("protocol.refused")).message).toContain("still working");
});

test("deploys drones and reports the system", async () => {
  writeFileSync(path.join(dir, "directives.md"), "- [ ] one\n- [x] two\n");
  const hud = await start([
    { id: "DEV", name: "Dev", steps: [{ drone: "shell" }, { drone: "shell" }] },
    { id: "STATUS", name: "Status", steps: [{ report: "system" }] },
  ]);
  hud.trigger("DEV");
  await hud.next("drone.deployed");
  await hud.next("drone.deployed");
  expect((await hud.next("protocol.finished")).hud).toBe("Dev complete.");
  hud.trigger("STATUS");
  const { hud: spoken, text } = await hud.next("protocol.finished");
  expect(spoken).toContain("2 drones active, 1 directive open.");
  expect(text).toContain("| Directives | 1 open of 2 |");
}, 90_000);
