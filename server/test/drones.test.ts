import { spawn as spawnProcess } from "node:child_process";
import os from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { childEnv } from "../src/childEnv.ts";
import { DroneManager } from "../src/drones/droneManager.ts";
import { connectDrones } from "../src/drones/droneSocket.ts";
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
    const a = m.deploy("shell");
    const b = m.deploy("claude");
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
        const d = m.deploy(kind);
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
    const id = m.list()[0]!.id;
    m.write(id, "echo kept-$((3+3))\n");
    await printed(m, id, /kept-6/);
    first.close();

    const got: DroneServerMessage[] = [];
    const second = connectDrones(m, (x) => got.push(x));
    second.handle({ type: "drone.attach", id });
    expect(got[0]).toMatchObject({ type: "drone.list", drones: [{ id }] });
    expect(got.find((x) => x.type === "drone.replay")).toMatchObject({ data: expect.stringContaining("kept-6") });
  });

  it("passes the gate's arguments and refuses --bare", () => {
    const m = manager({ extras: () => ({ args: ["--bare"] }) });
    expect(() => m.deploy("claude")).toThrow("--bare");
  });

  it("reports a missing folder instead of starting elsewhere", () => {
    expect(() => manager().deploy("shell", { cwd: "/no/such/folder" })).toThrow("Folder not found");
  });

  it("explains a missing claude command", () => {
    expect(() => launchCommand("claude", { PATH: "/nowhere" })).toThrow("Install Claude Code");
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
