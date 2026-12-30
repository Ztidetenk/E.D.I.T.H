import { type ChildProcess, execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import { killTree, killTreesNow } from "../drones/processTree.ts";
import { download, type RemoteFile } from "../speech/download.ts";

/** KoboldCpp (AGPL 3.0), as released by its author. Pinned and checked, so nothing else can run here. */
const VERSION = "1.126.2";
const PROGRAMS: Partial<Record<string, Omit<RemoteFile, "url"> & { asset: string }>> = {
  // The builds without CUDA are a seventh of the size, and use the graphics card through Vulkan.
  "win32-x64": {
    asset: "koboldcpp-nocuda.exe",
    name: `koboldcpp-${VERSION}.exe`,
    size: 91_750_726,
    sha256: "6943814a54ffdbf7b28d9097882cce866bbca237c35598ba91881932bf2234ac",
  },
  "linux-x64": {
    asset: "koboldcpp-linux-x64-nocuda",
    name: `koboldcpp-${VERSION}`,
    size: 109_352_008,
    sha256: "cbb0007d7b96ae6dc030af947601cf30f3ac1128f1c08eea9f6f96e80b1ea269",
  },
};
/** Anubis Mini 8B by TheDrummer, a roleplay model based on Llama 3.3 8B (Llama 3.3 licence). */
const MODEL: RemoteFile = {
  name: "Anubis-Mini-8B-v1h-Q4_K_M.gguf",
  url: "https://huggingface.co/TheDrummer/Anubis-Mini-8B-v1-GGUF/resolve/00475ca08bf10c8ee1c2e13e264097b8bb73851a/Anubis-Mini-8B-v1h-Q4_K_M.gguf",
  size: 4_920_744_544,
  sha256: "48d0fab0b15b3b573ec0aafd87b6b885c2f3d6b023a5d1549f31ba0eb724f39d",
};
export const CONTEXT_TOKENS = 8192;
/** KoboldCpp's usual port, so that SillyTavern finds it. Another one is used if that is taken. */
const PORT = 5001;
const START_LIMIT = 5 * 60_000;

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** What the module needs from the program that runs the model. */
export interface LocalModel {
  readonly installed: boolean;
  readonly running: boolean;
  install(onPercent: (percent: number) => void): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
  /** For when the server is about to exit. */
  stopNow(): void;
  /** Calls back with each piece of the reply. */
  chat(messages: ChatMessage[], onText: (text: string) => void, signal: AbortSignal): Promise<void>;
}

export class Kobold implements LocalModel {
  readonly #dir: string;
  readonly #ownModel: string | null;
  #child: ChildProcess | null = null;
  #url = "";
  #key = "";
  #starting: Promise<void> | null = null;

  constructor(dir: string, ownModel: string | null = null) {
    this.#dir = dir;
    this.#ownModel = ownModel;
    void this.#endLeftover();
  }

  get #files(): RemoteFile[] {
    const program = PROGRAMS[`${process.platform}-${process.arch}`];
    if (!program) throw new Error("There is no ready-made KoboldCpp for this kind of computer here.");
    const { asset, ...file } = program;
    const url = `https://github.com/LostRuins/koboldcpp/releases/download/v${VERSION}/${asset}`;
    return [{ ...file, url }, ...(this.#ownModel ? [] : [MODEL])];
  }

  get installed(): boolean {
    try {
      return this.#files.every(({ name, size }) => statSync(path.join(this.#dir, name)).size === size);
    } catch {
      return false;
    }
  }
  get running(): boolean {
    return this.#child !== null && this.#starting === null;
  }

  async install(onPercent: (percent: number) => void): Promise<void> {
    await download(this.#dir, this.#files, onPercent);
  }

  start(): Promise<void> {
    if (this.running) return Promise.resolve();
    return (this.#starting ??= this.#open().finally(() => (this.#starting = null)));
  }

  async #open(): Promise<void> {
    await this.#endLeftover();
    const model = this.#ownModel ?? path.join(this.#dir, MODEL.name);
    if (!existsSync(model)) throw new Error(`The model file is not there: ${model}`);
    const program = path.join(this.#dir, this.#files[0]!.name);
    if (process.platform !== "win32") chmodSync(program, 0o755);
    const port = await freePort(PORT).catch(() => freePort(0));
    this.#url = `http://127.0.0.1:${port}`;
    this.#key = this.#password();
    const child = spawn(
      program,
      // It works out by itself how much of the model fits on the graphics card next to her voice.
      ["--model", model, "--host", "127.0.0.1", "--port", String(port), "--contextsize", String(CONTEXT_TOKENS), "--skiplauncher", "--quiet"],
      // Any web page can call a port of this computer. Without the password it gets nothing.
      { cwd: this.#dir, env: { ...process.env, KCPP_PASSWORD: this.#key }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    );
    this.#child = child;
    // Kept for the reason of a failed start only. With --quiet it holds no part of a conversation.
    let log = "";
    const note = (chunk: Buffer) => (log = (log + chunk.toString()).slice(-1500));
    child.stdout!.on("data", note);
    child.stderr!.on("data", note);
    let ended: string | null = null;
    child.on("error", (error) => (ended = error.message));
    child.on("exit", (code, signal) => {
      ended ??= `KoboldCpp stopped (${signal ?? code}). ${log.trim().slice(-300)}`;
      if (this.#child === child) this.#child = null;
    });
    if (child.pid) writeFileSync(this.#pidFile, String(child.pid));

    const giveUp = Date.now() + START_LIMIT;
    for (;;) {
      if (ended) throw new Error(ended);
      if (this.#child !== child) throw new Error("The local model was stopped.");
      const answer = await fetch(`${this.#url}/api/v1/model`, { headers: this.#headers, signal: AbortSignal.timeout(2000) })
        .then((res) => res.json() as Promise<{ result?: string }>)
        .catch(() => null);
      if (answer?.result?.startsWith("koboldcpp/")) return;
      if (Date.now() > giveUp) {
        await this.stop();
        throw new Error("The local model did not get ready.");
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }

  async stop(): Promise<void> {
    const child = this.#child;
    this.#child = null;
    if (child?.pid && child.exitCode === null && child.signalCode === null) await killTree(child.pid);
    rmSync(this.#pidFile, { force: true });
  }

  stopNow(): void {
    const child = this.#child;
    this.#child = null;
    if (child?.pid && child.exitCode === null && child.signalCode === null) killTreesNow([child.pid]);
    rmSync(this.#pidFile, { force: true });
  }

  async chat(messages: ChatMessage[], onText: (text: string) => void, signal: AbortSignal): Promise<void> {
    const res = await fetch(`${this.#url}/v1/chat/completions`, {
      method: "POST",
      headers: this.#headers,
      body: JSON.stringify({ messages, stream: true, max_tokens: 320, temperature: 1, min_p: 0.05, rep_pen: 1.07, rep_pen_range: 1024 }),
      signal,
    });
    if (!res.ok || !res.body) throw new Error(`KoboldCpp answered ${res.status}.`);
    try {
      let rest = "";
      const decoder = new TextDecoder();
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
        rest = lines.pop()!;
        for (const line of lines) {
          if (!line.startsWith("data: ") || line.includes("[DONE]")) continue;
          const text = (JSON.parse(line.slice(6)) as { choices?: { delta?: { content?: string } }[] }).choices?.[0]?.delta?.content;
          if (text) onText(text);
        }
      }
    } finally {
      // Otherwise it would finish the reply that nobody waits for.
      if (signal.aborted) await fetch(`${this.#url}/api/extra/abort`, { method: "POST", headers: this.#headers, body: "{}" }).catch(() => undefined);
    }
  }

  get #headers() {
    return { "Content-Type": "application/json", Authorization: `Bearer ${this.#key}` };
  }
  get #pidFile(): string {
    return path.join(this.#dir, "pid");
  }

  /** Stays the same, so that SillyTavern has to be told only once. */
  #password(): string {
    const file = path.join(this.#dir, "password.txt");
    if (existsSync(file)) return readFileSync(file, "utf8").trim();
    const password = randomUUID();
    mkdirSync(this.#dir, { recursive: true });
    writeFileSync(file, password, { mode: 0o600 });
    return password;
  }

  /** A server that was ended the hard way leaves its model behind, with all of its memory. */
  async #endLeftover(): Promise<void> {
    if (!existsSync(this.#pidFile)) return;
    const pid = Number(readFileSync(this.#pidFile, "utf8"));
    if (!Number.isInteger(pid) || pid <= 1 || pid === this.#child?.pid) return;
    const [command, args] = process.platform === "win32" ? ["tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"]] : ["ps", ["-o", "command=", "-p", String(pid)]];
    const { stdout } = await promisify(execFile)(command as string, args as string[], { windowsHide: true }).catch(() => ({ stdout: "" }));
    // Another program may have the number by now.
    if (/koboldcpp/i.test(stdout)) await killTree(pid);
  }
}

function freePort(port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer().on("error", reject);
    probe.listen(port, "127.0.0.1", () => {
      const { port: free } = probe.address() as { port: number };
      probe.close(() => resolve(free));
    });
  });
}
