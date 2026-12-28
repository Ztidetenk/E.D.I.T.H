import { spawn } from "node:child_process";
import { stripVTControlCharacters } from "node:util";
import { childEnv } from "../childEnv.ts";
import { killTree } from "../drones/processTree.ts";
import type { ShellDialect } from "../gate/shellParse.ts";
import { StepError } from "./protocolEngine.ts";

/** Windows PowerShell otherwise prints in the old console code page. */
const UTF8 = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; ";
const MAX_OUTPUT = 50_000;
const TIME_LIMIT_MS = 10 * 60_000;

export const dialect: ShellDialect = process.platform === "win32" ? "powershell" : "posix";

/** Runs a command line in the system shell and returns what it printed, as Markdown. */
export async function runShell(command: string, cwd: string, signal: AbortSignal): Promise<string> {
  const [file, args] =
    process.platform === "win32"
      ? ["powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", UTF8 + command]]
      : ["/bin/sh", ["-c", command]];
  const child = spawn(file, args, {
    cwd,
    env: childEnv({ NO_COLOR: "1" }),
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  let output = "";
  const collect = (chunk: string) => (output = (output + chunk).slice(-MAX_OUTPUT));
  child.stdout.setEncoding("utf8").on("data", collect);
  child.stderr.setEncoding("utf8").on("data", collect);

  const stop = () => void (child.pid && killTree(child.pid).catch(() => child.kill("SIGKILL")));
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    stop();
  }, TIME_LIMIT_MS);
  signal.addEventListener("abort", stop, { once: true });
  if (signal.aborted) stop();

  try {
    const code = await new Promise<number | null>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    const text = `**${inline(command)}**\n\n${fenced(output)}`;
    if (timedOut) throw new StepError(`\`${command}\` was stopped after 10 minutes.`, text);
    if (code !== 0) throw new StepError(`\`${command}\` ended with exit code ${code}.`, text);
    return text;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}

/** Markdown code marks have to be longer than any run of backticks inside them. */
function marks(text: string, least: number): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map(([run]) => run.length));
  return "`".repeat(Math.max(least, longest + 1));
}

function inline(command: string): string {
  const mark = marks(command, 1);
  return mark.length > 1 ? `${mark} ${command} ${mark}` : `${mark}${command}${mark}`;
}

function fenced(output: string): string {
  const text = stripVTControlCharacters(output).trimEnd();
  if (!text) return "No output.";
  const mark = marks(text, 3);
  return `${mark}text\n${text}\n${mark}`;
}
