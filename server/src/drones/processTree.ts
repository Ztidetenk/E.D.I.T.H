import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export interface ProcessRow {
  pid: number;
  ppid: number;
  /** Start time as `ps` prints it. With the pid, it identifies one process even if the pid is reused. */
  started: string;
}

export function parsePs(out: string): ProcessRow[] {
  const rows: ProcessRow[] = [];
  for (const line of out.split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S.*?)\s*$/.exec(line);
    if (m) rows.push({ pid: Number(m[1]), ppid: Number(m[2]), started: m[3]! });
  }
  return rows;
}

/** The root process and everything below it, parents first. */
export function treeOf(root: number, rows: ProcessRow[]): ProcessRow[] {
  const found = rows.filter((r) => r.pid === root);
  for (let i = 0; i < found.length; i++) {
    for (const r of rows) if (r.ppid === found[i]!.pid && !found.includes(r)) found.push(r);
  }
  return found;
}

const PS = ["-A", "-o", "pid=,ppid=,lstart="];
const psOptions = () => ({ env: { ...process.env, LC_ALL: "C" }, maxBuffer: 16 * 1024 * 1024, encoding: "utf8" as const });

async function listProcesses(): Promise<ProcessRow[]> {
  return parsePs((await run("ps", PS, psOptions())).stdout);
}

function signal(pid: number, sig: NodeJS.Signals): void {
  try {
    process.kill(pid, sig);
  } catch {
    // Already gone.
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Stops one process and its descendants, and nothing else. The list is taken from the given root pid
 * at the moment of the call, never by matching on a name, so a `claude` the user started elsewhere is
 * never touched. A program that fully detached itself from the terminal is no longer a descendant and is missed.
 */
export async function killTree(root: number, graceMs = 1500): Promise<void> {
  if (process.platform === "win32") {
    await run("taskkill", ["/PID", String(root), "/T", "/F"], { windowsHide: true }).catch(() => undefined);
    return;
  }
  const targets = treeOf(root, await listProcesses());
  // Hang up first, as closing a terminal window does. Interactive shells ignore SIGTERM.
  for (const t of targets) signal(t.pid, "SIGHUP");
  for (const t of targets) signal(t.pid, "SIGCONT");

  const deadline = Date.now() + graceMs;
  for (;;) {
    const now = await listProcesses();
    const left = targets.filter((t) => now.some((r) => r.pid === t.pid && r.started === t.started));
    if (left.length === 0) return;
    if (Date.now() >= deadline) {
      for (const t of left) signal(t.pid, "SIGKILL");
      return;
    }
    await wait(100);
  }
}

/** The blocking version, for when the server itself is about to exit. */
export function killTreesNow(roots: number[]): void {
  if (roots.length === 0) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", [...roots.flatMap((pid) => ["/PID", String(pid)]), "/T", "/F"], { windowsHide: true });
    return;
  }
  const rows = parsePs(spawnSync("ps", PS, psOptions()).stdout ?? "");
  const pids = new Set([...roots, ...roots.flatMap((root) => treeOf(root, rows).map((r) => r.pid))]);
  for (const pid of pids) signal(pid, "SIGHUP");
  for (const pid of pids) signal(pid, "SIGKILL");
}
