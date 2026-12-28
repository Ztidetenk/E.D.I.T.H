import { spawn as spawnProcess } from "node:child_process";

/** The part of a node-pty terminal that drones use. */
export interface Terminal {
  readonly pid: number;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(signal?: string): void;
  onData(listener: (data: string) => void): void;
  onExit(listener: (event: { exitCode: number }) => void): void;
}
export interface TerminalOptions {
  cols: number;
  rows: number;
  cwd: string;
  env: Record<string, string>;
}
export interface TerminalSupport {
  spawn(file: string, args: string[], options: TerminalOptions): Terminal;
  /** True when node-pty could not load and drones run in the simple line mode. */
  limited: boolean;
}

/** node-pty is a native program, so it can be missing or refused on some machines. */
export async function loadTerminals(
  load: () => Promise<Pick<typeof import("@lydell/node-pty"), "spawn">> = () => import("@lydell/node-pty"),
): Promise<TerminalSupport> {
  try {
    const { spawn } = await load();
    return { limited: false, spawn: (file, args, options) => spawn(file, args, { name: "xterm-256color", ...options }) };
  } catch (error) {
    console.warn("[drones] node-pty did not load, so drones use the simple line mode:", error);
    return { limited: true, spawn: spawnLineMode };
  }
}

/**
 * Runs a shell without a real terminal: it takes one line at a time and full-screen programs do not work.
 * The echo and Backspace that a terminal would provide are done here.
 */
export function spawnLineMode(file: string, args: string[], { cwd, env }: TerminalOptions): Terminal {
  const shellArgs = /(pwsh|powershell)(\.exe)?$/i.test(file) ? [...args, "-NoExit", "-Command", "-"] : args;
  const child = spawnProcess(file, shellArgs, { cwd, env, windowsHide: true });
  const listeners: ((data: string) => void)[] = [];
  const emit = (data: string) => {
    // Pipes carry bare line feeds, which a terminal would draw as a staircase.
    const text = data.replace(/\r?\n/g, "\r\n");
    for (const l of listeners) l(text);
  };
  child.stdout.setEncoding("utf8").on("data", emit);
  child.stderr.setEncoding("utf8").on("data", emit);
  child.stdin.on("error", () => {});
  let line = "";
  return {
    pid: child.pid ?? 0,
    write(data) {
      // Arrow keys and other escape sequences mean nothing here.
      for (const char of data.replace(/\x1b(\[[0-9;?]*[A-Za-z~]|O.)?/g, "")) {
        if (char === "\r" || char === "\n") {
          emit("\n");
          child.stdin.write(`${line}\n`);
          line = "";
        } else if (char === "\x7f" || char === "\b") {
          if (line) emit("\b \b");
          line = line.slice(0, -1);
        } else if (char === "\x03") {
          emit("^C\n");
          line = "";
        } else if (char >= " ") {
          line += char;
          emit(char);
        }
      }
    },
    resize() {},
    kill: (signal) => void child.kill(signal as NodeJS.Signals | undefined),
    onData: (listener) => void listeners.push(listener),
    onExit(listener) {
      let done = false;
      const end = (exitCode: number) => {
        if (!done) listener({ exitCode });
        done = true;
      };
      child.once("exit", (code) => end(code ?? 1));
      child.once("error", (error) => {
        emit(`${error.message}\n`);
        end(1);
      });
    },
  };
}
