import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Mood } from "@edith/shared/mood";
import type { NaturalVoiceId, SpeechStatus } from "@edith/shared/speech";
import type { LoadSynthesizer, Synthesizer } from "./kokoro.ts";

/** Downloads the voice model once, keeps it loaded, and speaks one sentence at a time. */
export class SpeechService {
  status: SpeechStatus = { state: "absent", error: null };
  readonly #dir: string;
  readonly #load: LoadSynthesizer;
  readonly #onStatus: (status: SpeechStatus) => void;
  #voice: Synthesizer | null = null;
  #queue: Promise<unknown> = Promise.resolve();
  #opening: Promise<void> = Promise.resolve();

  constructor(dir: string, load: LoadSynthesizer, onStatus: (status: SpeechStatus) => void) {
    this.#dir = dir;
    this.#load = load;
    this.#onStatus = onStatus;
  }

  /** Written only after a complete download, so a broken one is never mistaken for the model. */
  get #marker(): string {
    return path.join(this.#dir, "complete");
  }

  /** Loads the model if an earlier run downloaded it. */
  async start(): Promise<void> {
    if (existsSync(this.#marker)) await (this.#opening = this.#open({ state: "loading" }));
  }

  async download(): Promise<void> {
    if (this.status.state !== "absent") return;
    await this.#open({ state: "downloading", percent: 0 });
  }

  /** Waits while the model loads. A sentence that was cancelled before its turn is skipped. */
  say(text: string, voice: NaturalVoiceId, cancelled?: AbortSignal, mood?: Mood): Promise<Uint8Array> {
    const result = Promise.all([this.#queue, this.status.state === "loading" && this.#opening]).then(() => {
      cancelled?.throwIfAborted();
      if (!this.#voice) throw new Error("The natural voice is not ready.");
      return this.#voice.say(text, voice, mood);
    });
    this.#queue = result.catch(() => {});
    return result;
  }

  async #open(first: SpeechStatus): Promise<void> {
    this.#set(first);
    try {
      if (first.state === "downloading") {
        await rm(this.#dir, { recursive: true, force: true });
        await mkdir(this.#dir, { recursive: true });
      }
      this.#voice = await this.#load(this.#dir, (percent) => {
        if (this.status.state === "downloading" && percent !== this.status.percent) this.#set({ state: "downloading", percent });
      });
      await writeFile(this.#marker, "");
      this.#set({ state: "ready" });
    } catch (error) {
      console.error("[speech]", error);
      const reason = error instanceof Error ? error.message : String(error);
      this.#set({ state: "absent", error: `The natural voice could not be ${first.state === "loading" ? "loaded" : "downloaded"}: ${reason}` });
    }
  }

  #set(status: SpeechStatus): void {
    this.status = status;
    this.#onStatus(status);
  }
}
