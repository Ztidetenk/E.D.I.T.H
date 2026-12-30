import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Mood } from "@edith/shared/mood";
import type { NaturalVoiceId, SpeechStatus } from "@edith/shared/speech";
import type { LoadSynthesizer, Synthesizer } from "./synthesizer.ts";

/** Downloads the voice model once, keeps it loaded, and speaks one sentence at a time. */
export class SpeechService {
  status: SpeechStatus = { state: "absent", error: null };
  /** Everything has arrived, so if it still does not work, another download will not help. */
  complete = false;
  readonly #dir: string;
  readonly #load: LoadSynthesizer;
  readonly #onStatus: (status: SpeechStatus) => void;
  readonly #resume: boolean;
  #voice: Synthesizer | null = null;
  #queue: Promise<unknown> = Promise.resolve();
  #opening: Promise<void> = Promise.resolve();

  /** With `resume`, the files of a broken download stay, for a loader that can go on from them. */
  constructor(dir: string, load: LoadSynthesizer, onStatus: (status: SpeechStatus) => void, resume = false) {
    this.#resume = resume;
    this.#dir = dir;
    this.#load = load;
    this.#onStatus = onStatus;
  }

  get installed(): boolean {
    return existsSync(this.#marker);
  }

  /** Written only after a complete download, so a broken one is never mistaken for the model. */
  get #marker(): string {
    return path.join(this.#dir, "complete");
  }

  /** Loads the model if an earlier run downloaded it. */
  async start(): Promise<void> {
    if (this.installed) await (this.#opening = this.#open({ state: "loading" }));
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
        if (!this.#resume) await rm(this.#dir, { recursive: true, force: true });
        await mkdir(this.#dir, { recursive: true });
      }
      this.#voice = await this.#load(this.#dir, (percent) => {
        this.complete = percent === 100;
        if (this.status.state === "downloading" && percent !== this.status.percent) this.#set({ state: "downloading", percent });
      });
      await writeFile(this.#marker, "");
      this.#set({ state: "ready", note: this.#voice.note });
    } catch (error) {
      console.error("[speech]", error);
      const reason = error instanceof Error ? error.message : String(error);
      this.#set({ state: "absent", error: `The natural voice could not be ${first.state === "loading" ? "loaded" : "installed"}: ${reason}` });
    }
  }

  #set(status: SpeechStatus): void {
    this.status = status;
    this.#onStatus(status);
  }
}
