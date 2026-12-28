import { spawn as spawnProcess } from "node:child_process";
import os from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { childEnv } from "../src/childEnv.ts";
import { DroneManager } from "../src/drones/droneManager.ts";
import { connectDrones } from "../src/drones/droneSocket.ts";
import { loadTerminals } from "../src/drones/terminal.ts";
import { launchCommand } from "../src/drones/launch.ts";
import { parsePs, treeOf } from "../src/drones/processTree.ts";
import { parseDroneMessage, type DroneServerMessage } from "@edith/shared/drones";

const posix = process.platform !== "win32";
const managers: DroneManager[] = [];
function manager(extra: Partial<ConstructorParameters<typeof DroneManager>[0]> = {}) {
  const m = new DroneManager({
    childEnv: (more) => childEnv({ PS1: "$ ", ...more }),
    defaultCwd: os.tmpdir(),
    launch: () => ({ file: "/bin/sh", args: [] }),
    ...extra,
  });
  managers.push(m);
  return m;
}
afterEach(async () => {
  await Promise.all(managers.splice(0).map((m) => m.standDown()));
});

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
async function until<T>(check: () => T | undefined | false | null, ms = 5000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = check();
    if (v) return v;
    if (Date.now() > end) throw new Error("Timed out");
    await new Promise((r) => setTimeout(r, 30));
  }
}
const printed = (m: DroneManager, id: string, re: RegExp) => until(() => re.exec(m.replay(id).data));

describe.runIf(posix)("drone sessions", () => {
  it("runs two drones side by side, each with its own input and output", async () => {
    const m = manager();
    const a = await m.deploy("shell");
    const b = await m.deploy("claude");
    expect([a.name, b.name]).toEqual(["DRONE-01 // SHELL", "DRONE-02 // CLAUDE CODE"]);
    m.write(a.id, "echo from-$((1+1))-a\n");
    m.write(b.id, "echo from-$((2+2))-b\n");
    await printed(m, a.id, /from-2-a/);
    await printed(m, b.id, /from-4-b/);
    expect(m.replay(a.id).data).not.toContain("from-4-b");
  });

  it("the kill switch stops every drone and its children, and nothing it did not start", async () => {
    const outside = spawnProcess("sleep", ["300"]);
    try {
      const m = manager();
      const pids: number[] = [];
      for (const kind of ["shell", "claude"] as const) {
        const d = await m.deploy(kind);
        // One child that ignores the hangup, so the forced stop is exercised too.
        m.write(d.id, "(trap '' HUP; exec sleep 300) & echo pid=$!.\n");
        pids.push(Number((await printed(m, d.id, /pid=(\d+)\./))[1]));
      }
      expect(pids.every(alive)).toBe(true);
      expect(await m.standDown()).toEqual({ stopped: 2, failed: 0 });
      expect(m.list().map((d) => d.status)).toEqual(["offline", "offline"]);
      await until(() => !pids.some(alive));
      expect(alive(outside.pid!)).toBe(true);
    } finally {
      outside.kill();
    }
  });

  it("keeps drones running when a HUD disconnects, and replays output to the next one", async () => {
    const m = manager();
    const first = connectDrones(m, () => undefined);
    first.handle({ type: "drone.deploy", kind: "shell" });
    const { id } = await until(() => m.list()[0]);
    m.write(id, "echo kept-$((3+3))\n");
    await printed(m, id, /kept-6/);
    first.close();

    const got: DroneServerMessage[] = [];
    const second = connectDrones(m, (x) => got.push(x));
    second.handle({ type: "drone.attach", id });
    expect(got[0]).toMatchObject({ type: "drone.list", drones: [{ id }] });
    expect(got.find((x) => x.type === "drone.replay")).toMatchObject({ data: expect.stringContaining("kept-6") });
  });

  it("passes the gate's arguments, and tells it when the process ends", async () => {
    const onExit = vi.fn();
    const m = manager({ extras: (_kind, label) => ({ args: ["-c", 'echo "$GATE"; sleep 300'], env: { GATE: label }, onExit }) });
    const d = await m.deploy("claude");
    await printed(m, d.id, /DRONE-01/);
    expect(onExit).not.toHaveBeenCalled();
    await m.stop(d.id);
    expect(onExit).toHaveBeenCalledOnce();
  });

  it("refuses --bare", async () => {
    const m = manager({ extras: () => ({ args: ["--bare"] }) });
    await expect(m.deploy("claude")).rejects.toThrow("--bare");
  });

  it("does not start a drone that was still being prepared when the kill switch was used", async () => {
    let go!: () => void;
    const m = manager({ prepare: () => new Promise((r) => (go = r)) });
    const deployed = m.deploy("claude");
    await m.standDown();
    go();
    await expect(deployed).rejects.toThrow("stood down");
    expect(m.list()).toEqual([]);
  });

  it("reports a missing folder instead of starting elsewhere", async () => {
    await expect(manager().deploy("shell", { cwd: "/no/such/folder" })).rejects.toThrow("Folder not found");
  });

  it("explains a missing claude command", () => {
    expect(() => launchCommand("claude", { PATH: "/nowhere" })).toThrow("Install Claude Code");
  });
});

describe.runIf(!posix)("drone sessions on Windows", () => {
  it("runs two PowerShell drones, and the kill switch stops both with their children only", async () => {
    const outside = spawnProcess("ping", ["-n", "300", "127.0.0.1"], { stdio: "ignore" });
    try {
      const m = manager({ launch: (_kind, env) => launchCommand("shell", env) });
      const drones = [await m.deploy("shell"), await m.deploy("shell")];
      const pids: number[] = [];
      for (const d of drones) {
        m.write(d.id, "$p = Start-Process ping -ArgumentList '-n 300 127.0.0.1' -NoNewWindow -PassThru; \"pid=$($p.Id).\"\r");
        pids.push(Number((await until(() => /pid=(\d+)\./.exec(m.replay(d.id).data), 45_000))[1]));
      }
      expect(pids.every(alive)).toBe(true);
      expect(await m.standDown()).toEqual({ stopped: 2, failed: 0 });
      await until(() => !pids.some(alive), 10_000);
      expect(alive(outside.pid!)).toBe(true);
    } finally {
      outside.kill();
    }
  }, 120_000);
});

describe("when a terminal misbehaves", () => {
  const broken = () => loadTerminals(() => Promise.reject(new Error("no native module")));

  it("falls back to a simple shell when node-pty cannot load, and the kill switch still works", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const m = manager({ terminals: broken, launch: (_kind, env) => launchCommand("shell", env) });
    const d = await m.deploy("shell");
    expect(d.limited).toBe(true);
    m.write(d.id, "echo simX\x7fple-mode\r");
    // Once as typed, once as output.
    await until(() => m.replay(d.id).data.split("ple-mode").length > 2, 30_000);
    expect(m.replay(d.id).data).toContain("simple-mode");
    expect(await m.standDown()).toEqual({ stopped: 1, failed: 0 });
    await expect(m.deploy("claude")).rejects.toThrow("real terminal");
  }, 60_000);

  it("survives a resize or a key press that arrives as the program ends", async () => {
    const late = () => {
      throw new Error("Cannot resize a pty that has already exited");
    };
    const pty = { pid: 0, write: late, resize: late, kill() {}, onData() {}, onExit: (l: (e: { exitCode: number }) => void) => void (end = l) };
    let end: (e: { exitCode: number }) => void = () => {};
    const m = manager({ terminals: async () => ({ limited: false, spawn: () => pty }) });
    const d = await m.deploy("shell");
    expect(() => m.resize(d.id, 80, 24)).not.toThrow();
    expect(() => m.write(d.id, "x")).not.toThrow();
    end({ exitCode: 0 });
    expect(m.list()[0]!.status).toBe("offline");
    expect(() => m.resize(d.id, 80, 24)).not.toThrow();
  });
});

describe("messages and process lists", () => {
  it("rejects malformed messages", () => {
    expect(parseDroneMessage({ type: "drone.deploy", kind: "rm" })).toBeNull();
    expect(parseDroneMessage({ type: "drone.resize", id: "a", cols: 0, rows: 9 })).toBeNull();
    expect(parseDroneMessage({ type: "drone.input", id: "a", data: "x" })).not.toBeNull();
  });

  it("finds only the descendants of the root", () => {
    const rows = parsePs(" 1 0 Mon Dec 28 09:00:00 2026\n 5 1 Mon Dec 28 09:00:01 2026\n 6 5 x y\n 7 1 x y\n 8 6 x y\n");
    expect(treeOf(5, rows).map((r) => r.pid)).toEqual([5, 6, 8]);
  });
});
