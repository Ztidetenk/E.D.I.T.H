import { type ChildProcess, execFile, spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import type { LinkStatus } from "@edith/shared/protocol";
import { childEnv } from "./childEnv.ts";

/** How to start the CLI: `command` with `prefix` in front of the real arguments. */
export interface ClaudeCommand {
  command: string;
  prefix: string[];
}

/**
 * Finds `claude` without a shell. On Windows an npm install puts a claude.cmd
 * script on PATH, which Node cannot run without one, so look behind it.
 */
export function findClaude(
  override: string | null,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): ClaudeCommand | null {
  if (override) return isFile(override) ? direct(override) : null;
  const searchPath = Object.entries(env).find(([name]) => name.toUpperCase() === "PATH")?.[1] ?? "";
  for (const dir of searchPath.split(platform === "win32" ? ";" : ":").filter(Boolean)) {
    if (platform !== "win32") {
      const file = path.join(dir, "claude");
      if (isFile(file)) return direct(file);
      continue;
    }
    const exe = path.join(dir, "claude.exe");
    if (isFile(exe)) return direct(exe);
    if (isFile(path.join(dir, "claude.cmd"))) {
      const pkg = path.join(dir, "node_modules", "@anthropic-ai", "claude-code");
      for (const file of [path.join(pkg, "bin", "claude.exe"), path.join(pkg, "cli.js")]) {
        if (isFile(file)) return direct(file);
      }
    }
  }
  return null;
}

function direct(file: string): ClaudeCommand {
  return /\.[cm]?js$/i.test(file)
    ? { command: process.execPath, prefix: [file] }
    : { command: file, prefix: [] };
}

function isFile(file: string): boolean {
  return existsSync(file) && statSync(file).isFile();
}

export function spawnClaude(
  claude: ClaudeCommand,
  args: string[],
  options: { cwd: string; env: Record<string, string> },
): ChildProcess {
  return spawn(claude.command, [...claude.prefix, ...args], {
    ...options,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
}

/** Ends a run together with whatever it started. */
export function stopClaude(child: ChildProcess): void {
  if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return;
  if (process.platform === "win32") {
    execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }, () => {});
    return;
  }
  // SIGINT lets Claude record the turn as interrupted, so it can be resumed.
  child.kill("SIGINT");
  const timer = setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
  }, 2000);
  timer.unref();
  child.once("exit", () => clearTimeout(timer));
}

interface CommandOutput {
  stdout: string;
  stderr: string;
  failed: boolean;
}

function run(claude: ClaudeCommand, args: string[], cwd: string): Promise<CommandOutput> {
  return new Promise((resolve) => {
    execFile(
      claude.command,
      [...claude.prefix, ...args],
      { cwd, env: childEnv(), timeout: 20_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => resolve({ stdout, stderr, failed: error !== null }),
    );
  });
}

export async function checkLink(claude: ClaudeCommand | null, cwd: string): Promise<LinkStatus> {
  if (!claude) {
    return {
      state: "cli_missing",
      cliVersion: null,
      authMethod: null,
      banner: "E.D.I.T.H. NETWORK OFFLINE — CLAUDE CODE NOT FOUND",
      detail: "Install Claude Code, or set CLAUDE_BIN in .env to the full path of the claude executable.",
    };
  }
  const [version, auth] = await Promise.all([
    run(claude, ["--version"], cwd),
    run(claude, ["auth", "status"], cwd),
  ]);
  return readLink(version, auth);
}

/** `claude auth status` exits with 1 when logged out, so read its JSON before its exit code. */
export function readLink(version: CommandOutput, auth: CommandOutput): LinkStatus {
  const cliVersion = version.stdout.match(/\d+\.\d+\.\d+\S*/)?.[0] ?? null;
  let parsed: { loggedIn?: unknown; authMethod?: unknown; apiProvider?: unknown } | null = null;
  try {
    parsed = JSON.parse(auth.stdout);
  } catch {
    // Handled below: older CLIs have no JSON status.
  }
  if (!cliVersion || typeof parsed?.loggedIn !== "boolean") {
    return {
      state: "cli_error",
      cliVersion,
      authMethod: null,
      banner: "E.D.I.T.H. NETWORK OFFLINE — CLAUDE CODE IS NOT RESPONDING",
      detail:
        "Could not read `claude auth status`. Update Claude Code with `claude update`. " +
        (auth.stderr || version.stderr).trim().slice(0, 300),
    };
  }
  const authMethod = typeof parsed.authMethod === "string" ? parsed.authMethod : null;
  if (!parsed.loggedIn) {
    return {
      state: "logged_out",
      cliVersion,
      authMethod,
      banner: "E.D.I.T.H. NETWORK OFFLINE — RUN 'claude' IN TERMINAL TO RE-AUTHENTICATE",
      detail: "Claude Code is installed but not signed in. Run `claude` in a terminal and log in with your Claude account.",
    };
  }
  const provider = parsed.apiProvider ?? "firstParty";
  if (authMethod !== "claude.ai" || provider !== "firstParty") {
    return {
      state: "wrong_auth",
      cliVersion,
      authMethod,
      banner: "E.D.I.T.H. NETWORK LOCKED — CLAUDE CODE IS NOT USING YOUR SUBSCRIPTION",
      detail:
        `Claude Code reports "${authMethod ?? "unknown"}" (${String(provider)}) instead of a claude.ai login. ` +
        "Look for apiKeyHelper or an env block in your Claude Code settings, then run `claude auth login`.",
    };
  }
  return { state: "ready", cliVersion, authMethod, banner: null, detail: null };
}

/**
 * Options for every `claude -p`, as far as the installed CLI knows them.
 *
 * Newer versions keep the instructions a conversation started with and ignore later ones. E.D.I.T.H. talks in
 * one long conversation, so she would never learn of a new memory, another character or an update of herself.
 *
 * The docs say `claude -p` will use bare mode by default in a future release.
 * No opt-out is documented yet, so use one as soon as the installed CLI lists it.
 */
export async function printOptions(claude: ClaudeCommand, cwd: string): Promise<string[]> {
  const help = await run(claude, ["--help"], cwd);
  const knows = (option: string) => new RegExp(`^\\s*${option}\\b`, "m").test(help.stdout);
  return [...(knows("--no-bare") ? ["--no-bare"] : []), ...(knows("--system-prompt-snapshot") ? ["--system-prompt-snapshot", "off"] : [])];
}
