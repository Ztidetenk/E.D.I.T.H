import { type ChildProcess, fork } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SOUND_RATE } from "@edith/shared/attachments";
import type { Line } from "./lines.ts";
import type { ListenReply, ListenRequest } from "./listenEngine.ts";

const ENGINE = fileURLToPath(new URL("./listenEngine.ts", import.meta.url));
/** The loaded model holds several hundred megabytes, so it goes when nobody needs it. */
const IDLE = 5 * 60_000;
/** Whisper hears 30 seconds at a time. */
const WINDOW = 30 * SOUND_RATE;
/** Look for a pause in the last part of a window, so that no word is cut in two. */
const SEARCH = 6 * SOUND_RATE;
const STEP = SOUND_RATE / 10;
/** Whisper makes words up when there is nothing to hear. */
const SILENCE = 0.002;

export type OnProgress = (step: "download" | "listen", percent: number) => void;

/** Writes down what is said in a recording, one recording at a time. */
export class Listener {
  readonly #dir: string;
  readonly #entry: string;
  #engine: Promise<ChildProcess> | null = null;
  #child: ChildProcess | null = null;
  #queue: Promise<unknown> = Promise.resolve();
  #idle: NodeJS.Timeout | undefined;
  #nextId = 0;
  #stopped = false;

  /** The model is downloaded into `dir` the first time it is needed. */
  constructor(dir: string, entry = ENGINE) {
    this.#dir = dir;
    this.#entry = entry;
  }

  transcribe(sound: Float32Array, cancelled: AbortSignal, onProgress: OnProgress): Promise<Line[]> {
    const result = this.#queue.then(() => this.#transcribe(sound, cancelled, onProgress));
    this.#queue = result.catch(() => {});
    return result;
  }

  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#idle);
    this.#child?.kill();
  }

  async #transcribe(sound: Float32Array, cancelled: AbortSignal, onProgress: OnProgress): Promise<Line[]> {
    cancelled.throwIfAborted();
    clearTimeout(this.#idle);
    try {
      const engine = await (this.#engine ??= this.#open((percent) => onProgress("download", percent)));
      const lines: Line[] = [];
      let language: string | null = null;
      for (const [start, end] of windows(sound)) {
        cancelled.throwIfAborted();
        onProgress("listen", Math.floor((100 * start) / sound.length));
        const part = sound.slice(start, end);
        if (loudness(part, 0, part.length) < SILENCE) continue;
        const heard = await this.#hear(engine, part, language);
        // Music at the start says nothing about the language.
        if (heard.lines.length > 0) language = heard.language;
        lines.push(...heard.lines.map(({ at, text }) => ({ at: at + start / SOUND_RATE, text })));
      }
      return lines;
    } finally {
      this.#idle = setTimeout(() => this.#child?.kill(), IDLE).unref();
    }
  }

  #hear(engine: ChildProcess, sound: Float32Array, language: string | null): Promise<{ lines: Line[]; language: string }> {
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const settle = (done: () => void) => {
        engine.off("message", onReply);
        engine.off("exit", onExit);
        done();
      };
      const onReply = (reply: ListenReply) => {
        if (reply.type === "heard" && reply.id === id) settle(() => resolve(reply));
        if (reply.type === "hearFailed" && reply.id === id) settle(() => reject(new Error(reply.message)));
      };
      const onExit = () => settle(() => reject(new Error("The speech reader stopped.")));
      engine.on("message", onReply).on("exit", onExit);
      if (engine.exitCode !== null || engine.signalCode !== null) return onExit();
      engine.send({ type: "hear", id, sound, language } satisfies ListenRequest, () => {});
    });
  }

  async #open(onPercent: (percent: number) => void): Promise<ChildProcess> {
    // Written only after a complete download, so a broken one is never mistaken for the model.
    const marker = path.join(this.#dir, "complete");
    const installed = existsSync(marker);
    try {
      if (!installed) {
        await rm(this.#dir, { recursive: true, force: true });
        await mkdir(this.#dir, { recursive: true });
        onPercent(0);
      }
      const engine = await this.#start(installed ? () => {} : onPercent);
      await writeFile(marker, "");
      return engine;
    } catch (error) {
      this.#engine = null;
      throw error;
    }
  }

  #start(onPercent: (percent: number) => void): Promise<ChildProcess> {
    return new Promise((resolve, reject) => {
      if (this.#stopped) return reject(new Error("The server is stopping."));
      const child = fork(this.#entry, { serialization: "advanced" });
      this.#child = child;
      const gone = (why: string) => {
        if (this.#child === child) this.#child = this.#engine = null;
        reject(new Error(why));
      };
      child.on("error", (error) => gone(error.message));
      child.on("exit", (code, signal) => gone(`The speech reader stopped (${signal ?? code}).`));
      child.on("message", (reply: ListenReply) => {
        if (reply.type === "percent") onPercent(reply.percent);
        if (reply.type === "loaded") resolve(child);
        if (reply.type === "loadFailed") {
          reject(new Error(reply.message));
          child.kill();
        }
      });
      child.send({ type: "load", dir: this.#dir } satisfies ListenRequest, () => {});
    });
  }
}

/** Splits a recording into parts of at most 30 seconds that end at the quietest moment nearby. */
export function* windows(sound: Float32Array): Generator<[start: number, end: number]> {
  let start = 0;
  while (sound.length - start > WINDOW) {
    let cut = start + WINDOW;
    let quietest = Infinity;
    for (let at = start + WINDOW - SEARCH; at + STEP <= start + WINDOW; at += STEP) {
      const level = loudness(sound, at, at + STEP);
      if (level < quietest) [quietest, cut] = [level, at + STEP / 2];
    }
    yield [start, cut];
    start = cut;
  }
  if (start < sound.length) yield [start, sound.length];
}

function loudness(sound: Float32Array, from: number, to: number): number {
  let sum = 0;
  for (let i = from; i < to; i++) sum += sound[i]! ** 2;
  return Math.sqrt(sum / (to - from));
}
