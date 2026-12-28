import { EventEmitter } from "node:events";
import { statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { LaunchCommand } from "./launch.ts";
import { killTree, killTreesNow } from "./processTree.ts";
import { loadTerminals, type Terminal, type TerminalSupport } from "./terminal.ts";
import type { DroneInfo, DroneKind, DroneServerMessage, DroneStatus } from "@edith/shared/drones";

const SCROLLBACK_CHARS = 400_000;
const IDLE_AFTER_MS = 1200;
const STOP_TIMEOUT_MS = 5000;

const LABEL: Record<DroneKind, string> = { claude: "CLAUDE CODE", shell: "SHELL" };

interface Drone {
  id: string;
  name: string;
  kind: DroneKind;
  cwd: string;
  status: DroneStatus;
  startedAt: number;
  exitCode: number | null;
  limited: boolean;
  pty: Terminal;
  chunks: string[];
  chars: number;
  seq: number;
  idleTimer?: NodeJS.Timeout;
  exited: Promise<void>;
  stopping?: Promise<boolean>;
}

export interface DroneManagerOptions {
  /** Builds the environment for a drone, without any credential that outranks the claude.ai login. */
  childEnv: (extra?: NodeJS.ProcessEnv) => Record<string, string>;
  launch: (kind: DroneKind, env: NodeJS.ProcessEnv) => LaunchCommand;
  defaultCwd: string;
  /** Runs before a drone starts, and throws a readable error when it must not. */
  prepare?: (kind: DroneKind) => Promise<void>;
  /** What to add for one process. The confirmation gate comes in here. `label` is "DRONE-01". */
  extras?: (kind: DroneKind, label: string) => { args?: string[]; env?: NodeJS.ProcessEnv; onExit?: () => void };
  maxDrones?: number;
  terminals?: () => Promise<TerminalSupport>;
}

export interface DeployOptions {
  cwd?: string;
  cols?: number;
  rows?: number;
  /** A first message for a claude drone. */
  prompt?: string;
}

/**
 * Owns the drone terminals. A drone belongs to the server and not to a browser tab, so it keeps running
 * when the page reloads. It ends when it is stopped, when its program exits, or when the server shuts down.
 */
export class DroneManager extends EventEmitter<{ message: [DroneServerMessage] }> {
  private readonly drones = new Map<string, Drone>();
  private readonly options: DroneManagerOptions;
  private nextNumber = 1;
  private terminals: Promise<TerminalSupport> | undefined;
  private standDowns = 0;

  constructor(options: DroneManagerOptions) {
    super();
    this.options = options;
    this.setMaxListeners(0);
  }

  /** Goes up each time the kill switch is used. */
  get standDownCount(): number {
    return this.standDowns;
  }

  list(): DroneInfo[] {
    return [...this.drones.values()].map(({ id, name, kind, cwd, status, startedAt, exitCode, limited }) => ({
      id, name, kind, cwd, status, startedAt, exitCode, limited,
    }));
  }

  async deploy(kind: DroneKind, opts: DeployOptions = {}): Promise<DroneInfo> {
    const before = this.standDowns;
    await this.options.prepare?.(kind);
    this.terminals ??= (this.options.terminals ?? loadTerminals)();
    const terminals = await this.terminals;
    // A drone that was still being prepared must not appear after the kill switch.
    if (before !== this.standDowns) throw new Error("Deployment cancelled: the drones were stood down.");
    return this.launch(terminals, kind, opts);
  }

  private launch(
    terminals: TerminalSupport,
    kind: DroneKind,
    opts: DeployOptions,
  ): DroneInfo {
    if (terminals.limited && kind === "claude") {
      throw new Error("Claude drones need a real terminal, and node-pty could not load on this computer. Run npm install again without --omit=optional.");
    }
    const live = [...this.drones.values()].filter((d) => d.status !== "offline").length;
    const max = this.options.maxDrones ?? 8;
    if (live >= max) throw new Error(`${max} drones are already deployed. Stop one first.`);

    const cwd = resolveCwd(opts.cwd, this.options.defaultCwd);
    const number = String(this.nextNumber++).padStart(2, "0");
    const extras = this.options.extras?.(kind, `DRONE-${number}`) ?? {};
    const env = this.options.childEnv({ ...extras.env, TERM: "xterm-256color", COLORTERM: "truecolor" });
    const command = this.options.launch(kind, env);
    const args = [...command.args, ...(extras.args ?? [])];
    // Claude's bare mode ignores the claude.ai login, so it must never be switched on from here.
    if (args.includes("--bare")) throw new Error("--bare is not allowed.");
    // Added after the check above and behind "--", so the text is never read as an option.
    if (opts.prompt && kind === "claude") args.push("--", opts.prompt);
    let pty: Terminal;
    try {
      pty = terminals.spawn(command.file, args, {
        cols: opts.cols ?? 100,
        rows: opts.rows ?? 30,
        cwd,
        env,
      });
    } catch (error) {
      extras.onExit?.();
      throw error;
    }

    let markExited!: () => void;
    const drone: Drone = {
      id: `drone-${number}`,
      name: `DRONE-${number} // ${LABEL[kind]}`,
      kind,
      cwd,
      status: "online",
      startedAt: Date.now(),
      exitCode: null,
      limited: terminals.limited,
      pty,
      chunks: [],
      chars: 0,
      seq: 0,
      exited: new Promise((r) => (markExited = r)),
    };
    this.drones.set(drone.id, drone);

    pty.onData((data) => this.onOutput(drone, data));
    pty.onExit(({ exitCode }) => {
      clearTimeout(drone.idleTimer);
      drone.status = "offline";
      drone.exitCode = exitCode;
      extras.onExit?.();
      markExited();
      this.publishList();
    });

    this.scheduleIdle(drone);
    this.publishList();
    return this.list().find((d) => d.id === drone.id)!;
  }

  replay(id: string): { data: string; seq: number } {
    const d = this.get(id);
    return { data: d.chunks.join(""), seq: d.seq };
  }

  write(id: string, data: string): void {
    const d = this.get(id);
    ifRunning(d, () => d.pty.write(data));
  }

  resize(id: string, cols: number, rows: number): void {
    const d = this.get(id);
    ifRunning(d, () => d.pty.resize(cols, rows));
  }

  /** Resolves to true once the process has ended. */
  stop(id: string): Promise<boolean> {
    const d = this.get(id);
    if (d.status === "offline") return Promise.resolve(true);
    d.stopping ??= this.stopDrone(d).finally(() => (d.stopping = undefined));
    return d.stopping;
  }

  /** Drops an ended drone from the list. */
  remove(id: string): void {
    const d = this.get(id);
    if (d.status !== "offline") throw new Error(`${d.name} is still running. Stop it first.`);
    this.drones.delete(id);
    this.publishList();
  }

  /** The kill switch. It only knows the drones in this map, so nothing else on the machine is stopped. */
  async standDown(): Promise<{ stopped: number; failed: number }> {
    this.standDowns++;
    const live = [...this.drones.values()].filter((d) => d.status !== "offline");
    const results = await Promise.all(live.map((d) => this.stop(d.id)));
    const stopped = results.filter(Boolean).length;
    const result = { stopped, failed: results.length - stopped };
    this.emit("message", { type: "drone.stoodDown", ...result });
    return result;
  }

  /** Stops everything before the server process ends, without waiting. */
  shutdown(): void {
    killTreesNow([...this.drones.values()].filter((d) => d.status !== "offline").map((d) => d.pty.pid));
  }

  private async stopDrone(d: Drone): Promise<boolean> {
    clearTimeout(d.idleTimer);
    d.status = "stopping";
    this.publishList();
    try {
      await killTree(d.pty.pid);
    } catch {
      // Listing processes failed. Ending the terminal itself still works.
      try {
        d.pty.kill(process.platform === "win32" ? undefined : "SIGKILL");
      } catch {
        // Already gone.
      }
    }
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<void>((r) => (timer = setTimeout(r, STOP_TIMEOUT_MS)));
    await Promise.race([d.exited, timeout]);
    clearTimeout(timer);
    return (d.status as DroneStatus) === "offline";
  }

  private onOutput(d: Drone, data: string): void {
    d.chunks.push(data);
    d.chars += data.length;
    while (d.chars > SCROLLBACK_CHARS && d.chunks.length > 1) d.chars -= d.chunks.shift()!.length;
    d.seq++;
    this.emit("message", { type: "drone.output", id: d.id, data, seq: d.seq });
    if (d.status === "idle") {
      d.status = "online";
      this.publishList();
    }
    if (d.status === "online") this.scheduleIdle(d);
  }

  private scheduleIdle(d: Drone): void {
    clearTimeout(d.idleTimer);
    d.idleTimer = setTimeout(() => {
      if (d.status !== "online") return;
      d.status = "idle";
      this.publishList();
    }, IDLE_AFTER_MS);
    d.idleTimer.unref();
  }

  private publishList(): void {
    this.emit("message", { type: "drone.list", drones: this.list() });
  }

  private get(id: string): Drone {
    const d = this.drones.get(id);
    if (!d) throw new Error(`There is no drone called ${id}.`);
    return d;
  }
}

/** On Windows, node-pty throws when a late resize reaches a terminal that has just ended. */
function ifRunning(d: Drone, action: () => void): void {
  if (d.status === "offline" || d.status === "stopping") return;
  try {
    action();
  } catch {
    // It ended between the check and the call. onExit reports that.
  }
}

function resolveCwd(requested: string | undefined, fallback: string): string {
  if (!requested) return fallback;
  const full = path.resolve(fallback, requested.replace(/^~(?=$|[\\/])/, os.homedir()));
  if (!statSync(full, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`Folder not found: ${full}`);
  return full;
}
