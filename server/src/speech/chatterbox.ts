import { createWriteStream, existsSync, statSync } from "node:fs";
import { mkdir, readFile, rename } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Mood } from "@edith/shared/mood";
import type { InferenceSession, OnnxValue, Tensor, TypedTensor } from "onnxruntime-node";
import { type LoadSynthesizer, toWav, trimSilence } from "./synthesizer.ts";

/**
 * Chatterbox Turbo by Resemble AI (MIT), which acts: it laughs, sighs and changes its tone with the words.
 * A language model writes speech tokens, 25 for a second, and a decoder turns them into sound.
 * The revision is pinned, so an update of the model cannot change her voice.
 */
const SOURCE = "https://huggingface.co/ResembleAI/chatterbox-turbo-ONNX/resolve";
const REVISION = "d21799bd0354adb85e348b8a0442a8405110a2cf";
const LANGUAGE_MODEL = "onnx/language_model_q4.onnx";
const EMBEDDER = "onnx/embed_tokens_q4.onnx";
const DECODER = "onnx/conditional_decoder.onnx";
/** With their sizes in bytes, for the progress and to notice a broken download. */
export const FILES: Record<string, number> = {
  "tokenizer.json": 3_562_272,
  "tokenizer_config.json": 414,
  "onnx/embed_tokens_q4.onnx": 2_844,
  "onnx/embed_tokens_q4.onnx_data": 37_286_384,
  "onnx/language_model_q4.onnx": 274_572,
  "onnx/language_model_q4.onnx_data": 204_456_572,
  "onnx/conditional_decoder.onnx": 1_889_468,
  "onnx/conditional_decoder.onnx_data": 768_593_792,
};

const RATE = 24_000;
const TOKENS_PER_SECOND = 25;
const LAYERS = 24;
const HEADS = 16;
const HEAD_SIZE = 64;
const HIDDEN = 1024;
const START = 6561;
const STOP = 6562;
const SILENCE = 4299;

/** Slower than this and the pauses between sentences grow longer than the sentences. */
const MIN_SPEED = 0.9;

const TEMPERATURE = 0.8;
const TOP_K = 1000;
const TOP_P = 0.95;
const REPEAT_PENALTY = 1.2;

type Ort = typeof import("onnxruntime-node");
type Device = "webgpu" | "cpu";
type Cache = Record<string, OnnxValue>;

/** What the model hears of a voice before it speaks: who it is, and in which tone. */
export interface Speaker {
  /** For the language model. */
  features: Float32Array;
  /** For the decoder. */
  mel: Float32Array;
  embedding: Float32Array;
  tokens: Int32Array;
}
const MEL_BANDS = 80;
const EMBEDDING = 192;

/**
 * The model copies the tone of what it hears first, much more than it follows the words. So Velvet has a file for
 * each tone. Qwen3-TTS invented the voice from a description, so nobody was recorded. In every file the part that sets
 * the tone comes from a clip in that mood, and the part that sets who speaks from the SEDUCTIVE clip. So she stays one
 * woman. TSUNDERE is her plain tone.
 */
const TONES: Record<Mood, string> = {
  TSUNDERE: "plain",
  PROUD: "proud",
  ANNOYED: "annoyed",
  FLUSTERED: "flustered",
  SEDUCTIVE: "seductive",
};

export async function readSpeaker(tone: string): Promise<Speaker> {
  const { buffer } = new Uint8Array(await readFile(new URL(`./velvet/${tone}.bin`, import.meta.url)));
  const [features, frames, tokens] = new Int32Array(buffer, 0, 3) as unknown as [number, number, number];
  let at = 12;
  const floats = (count: number) => new Float32Array(buffer, (at += 4 * count) - 4 * count, count);
  return {
    features: floats(features * HIDDEN),
    mel: floats(frames * MEL_BANDS),
    embedding: floats(EMBEDDING),
    tokens: new Int32Array(buffer, at, tokens),
  };
}

/** Files from an earlier attempt that are complete stay, so a broken download goes on where it stopped. */
async function download(dir: string, onPercent: (percent: number) => void): Promise<void> {
  const total = Object.values(FILES).reduce((a, b) => a + b);
  let done = 0;
  for (const [name, size] of Object.entries(FILES)) {
    const file = path.join(dir, name);
    if (existsSync(file) && statSync(file).size === size) {
      done += size;
      continue;
    }
    await mkdir(path.dirname(file), { recursive: true });
    const res = await fetch(`${SOURCE}/${REVISION}/${name}`);
    if (!res.ok || !res.body) throw new Error(`Hugging Face answered ${res.status} for ${name}.`);
    let got = 0;
    const count = new Transform({
      transform(chunk: Uint8Array, _encoding, next) {
        got += chunk.length;
        onPercent(Math.floor((100 * (done + got)) / total));
        next(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), count, createWriteStream(`${file}.part`));
    if (got !== size) throw new Error(`${name} arrived incomplete.`);
    await rename(`${file}.part`, file);
    done += size;
  }
}

/** The text as the model reads it best. */
export function script(text: string): string {
  let line = text
    .replace(/\u2026/g, "...")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s*[\u2013\u2014]\s*/g, ", ")
    .replace(/\b(?:tch|tsk|pff+t?)\b/gi, (sound) => (/^[A-Z]/.test(sound) ? "Ugh" : "ugh"))
    .replace(/\s+/g, " ")
    .trim();
  if (!/[.!?,"'\])-]$/.test(line)) line += ".";
  return line.replace(/^((?:\[[a-z ]+\]\s*)*)([a-z])/, (_, tags: string, letter: string) => tags + letter.toUpperCase());
}

/** Picks the next token by chance, from the likeliest ones that together make up TOP_P. */
export function sample(logits: Float32Array, used: Set<number>, random = Math.random): number {
  const scores = Float32Array.from(logits);
  for (const token of used) scores[token] = scores[token]! < 0 ? scores[token]! * REPEAT_PENALTY : scores[token]! / REPEAT_PENALTY;
  const order = Array.from(scores.keys())
    .sort((a, b) => scores[b]! - scores[a]!)
    .slice(0, TOP_K);
  const best = scores[order[0]!]!;
  const weights = order.map((token) => Math.exp((scores[token]! - best) / TEMPERATURE));
  const total = weights.reduce((a, b) => a + b);
  let kept = 0;
  let count = 0;
  while (count < weights.length && kept < TOP_P * total) kept += weights[count++]!;
  let left = random() * kept;
  for (let i = 0; i < count; i++) if ((left -= weights[i]!) <= 0) return order[i]!;
  return order[0]!;
}

/** Windows without a real graphics card has a slow stand-in for one. The check of that would take many minutes. */
const GPU_CHECK_MS = 60_000;

class Chatterbox {
  readonly #ort: Ort;
  /** Each tone, and the state of the model once it has heard it. Every sentence goes on from there. */
  readonly #tones = new Map<string, { speaker: Speaker; start: Cache }>();
  readonly #encode: (text: string) => number[];
  readonly #embedder: InferenceSession;
  readonly #model: InferenceSession;
  readonly #decoder: InferenceSession;
  /** Only while the graphics card is checked. */
  #giveUpAt = Infinity;

  private constructor(ort: Ort, encode: (text: string) => number[], sessions: InferenceSession[]) {
    this.#ort = ort;
    this.#encode = encode;
    [this.#embedder, this.#model, this.#decoder] = sessions as [InferenceSession, InferenceSession, InferenceSession];
  }

  static async open(ort: Ort, dir: string, device: Device, encode: (text: string) => number[]): Promise<Chatterbox> {
    const cacheNames = Array.from({ length: LAYERS }, (_, i) => [`present.${i}.key`, `present.${i}.value`]).flat();
    const create = (file: string, on: Device, options: InferenceSession.SessionOptions = {}) =>
      ort.InferenceSession.create(path.join(dir, file), { executionProviders: [on], logSeverityLevel: 3, ...options });
    const voice = new Chatterbox(ort, encode, [
      await create(EMBEDDER, "cpu"),
      // The cache stays on the graphics card, because copying it back for every token would take longer than the work itself.
      await create(LANGUAGE_MODEL, device, device === "webgpu" ? { preferredOutputLocation: Object.fromEntries(cacheNames.map((n) => [n, "gpu-buffer"])) } : {}),
      await create(DECODER, device),
    ]);
    if (device === "webgpu") voice.#giveUpAt = Date.now() + GPU_CHECK_MS;
    return voice;
  }

  async say(text: string, mood: Mood = "TSUNDERE"): Promise<Float32Array> {
    const { speaker, start } = this.#tones.get(TONES[mood])!;
    // About 14 characters are spoken in a second. Without a limit, a slip of the model goes on for minutes.
    const limit = Math.round((text.length / 14) * TOKENS_PER_SECOND * 2.5) + 50;
    let tokens = await this.#write(text, limit, speaker, start);
    if (tokens.length >= limit) tokens = await this.#write(text, limit, speaker, start);
    return this.#sound(tokens, speaker);
  }

  /** Lets the model hear each tone once. */
  async listen(): Promise<void> {
    for (const tone of Object.values(TONES)) await this.#hear(tone);
  }

  accept(): void {
    this.#giveUpAt = Infinity;
  }

  async close(): Promise<void> {
    for (const session of [this.#embedder, this.#model, this.#decoder]) await session.release();
  }

  async #hear(tone: string): Promise<void> {
    const speaker = await readSpeaker(tone);
    const { features } = speaker;
    const empty: Cache = {};
    for (let i = 0; i < LAYERS; i++) {
      for (const kind of ["key", "value"]) empty[`past_key_values.${i}.${kind}`] = new this.#ort.Tensor("float32", new Float32Array(0), [1, HEADS, 0, HEAD_SIZE]);
    }
    const length = features.length / HIDDEN;
    const { cache } = await this.#step(new this.#ort.Tensor("float32", features, [1, length, HIDDEN]), 0, empty);
    this.#tones.set(tone, { speaker, start: cache });
  }

  async #step(embeds: Tensor, past: number, cache: Cache): Promise<{ logits: Float32Array; cache: Cache }> {
    if (Date.now() > this.#giveUpAt) throw new Error("It is too slow for speech.");
    const length = embeds.dims[1]!;
    const out = await this.#model.run({
      inputs_embeds: embeds,
      attention_mask: new this.#ort.Tensor("int64", new BigInt64Array(past + length).fill(1n), [1, past + length]),
      position_ids: new this.#ort.Tensor("int64", BigInt64Array.from({ length }, (_, i) => BigInt(past + i)), [1, length]),
      ...cache,
    });
    const next: Cache = {};
    for (let i = 0; i < LAYERS; i++) {
      for (const kind of ["key", "value"]) next[`past_key_values.${i}.${kind}`] = out[`present.${i}.${kind}`]!;
    }
    const { data, dims } = out.logits as TypedTensor<"float32">;
    return { logits: data.slice(data.length - dims.at(-1)!), cache: next };
  }

  async #embed(ids: number[]): Promise<Tensor> {
    const out = await this.#embedder.run({ input_ids: new this.#ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]) });
    return Object.values(out)[0] as Tensor;
  }

  async #write(text: string, limit: number, speaker: Speaker, start: Cache): Promise<number[]> {
    // The model starts to speak after this token, which counts as text.
    let ids = this.#encode(text);
    let past = speaker.features.length / HIDDEN;
    let cache = start;
    const used = new Set([START]);
    const tokens: number[] = [];
    try {
      while (tokens.length < limit) {
        const { logits, cache: next } = await this.#step(await this.#embed(ids), past, cache);
        if (cache !== start) free(cache);
        cache = next;
        past += ids.length;
        const token = sample(logits, used);
        if (token === STOP) break;
        used.add(token);
        tokens.push(token);
        ids = [token];
      }
    } finally {
      if (cache !== start) free(cache);
    }
    return tokens;
  }

  async #sound(tokens: number[], { mel, embedding, tokens: before }: Speaker): Promise<Float32Array> {
    const all = [...before, ...tokens.filter((t) => t < START), SILENCE, SILENCE, SILENCE];
    const out = await this.#decoder.run({
      speech_tokens: new this.#ort.Tensor("int64", BigInt64Array.from(all, BigInt), [1, all.length]),
      speaker_embeddings: new this.#ort.Tensor("float32", embedding, [1, EMBEDDING]),
      speaker_features: new this.#ort.Tensor("float32", mel, [1, mel.length / MEL_BANDS, MEL_BANDS]),
    });
    return (Object.values(out)[0] as TypedTensor<"float32">).data;
  }
}

/** On the graphics card, nothing else gives this memory back. */
function free(cache: Cache): void {
  for (const value of Object.values(cache)) (value as Tensor).dispose();
}

/** Every line at about the same loudness, since the model varies it from one to the next. */
export function level(audio: Float32Array): Float32Array {
  let sum = 0;
  let peak = 0;
  let count = 0;
  for (const v of audio) {
    peak = Math.max(peak, Math.abs(v));
    if (Math.abs(v) > 0.01) {
      sum += v * v;
      count++;
    }
  }
  if (!count) return audio;
  const gain = Math.min(0.13 / Math.sqrt(sum / count), 0.95 / peak);
  return audio.map((v) => v * gain);
}

/** Loads the model on the graphics card, or on the processor if that is faster or the only way. */
export const loadChatterbox: LoadSynthesizer = async (dir, onPercent, avoidGpu = false) => {
  await download(dir, onPercent);
  const [ort, { Tokenizer }] = await Promise.all([import("onnxruntime-node"), import("@huggingface/tokenizers")]);
  const read = async (file: string) => JSON.parse(await readFile(path.join(dir, file), "utf8")) as object;
  const tokenizer = new Tokenizer(await read("tokenizer.json"), await read("tokenizer_config.json"));

  const minSpeed = Number(process.env.EDITH_VOICE_MIN_SPEED ?? MIN_SPEED);
  const devices: Device[] = avoidGpu || process.env.EDITH_VOICE_DEVICE === "cpu" ? ["cpu"] : ["webgpu", "cpu"];
  let voice: Chatterbox | null = null;
  let speed = 0;
  let device: Device = "cpu";
  for (const candidate of devices) {
    let opened: Chatterbox | null = null;
    try {
      opened = await Chatterbox.open(ort, dir, candidate, (text) => tokenizer.encode(text).ids);
      await opened.listen();
      // The first sentence also prepares the graphics card, so only the second one counts.
      await opened.say("Give me a second.");
      const began = performance.now();
      const audio = await opened.say("There. That should be everything you wanted from me.");
      const measured = (1000 * audio.length) / RATE / (performance.now() - began);
      console.log(`[speech] Chatterbox on ${candidate}: ${measured.toFixed(1)} times as fast as speech`);
      opened.accept();
      if (measured > speed) {
        await voice?.close();
        [voice, speed, device] = [opened, measured, candidate];
        opened = null;
      }
      if (speed >= minSpeed) break;
    } catch (error) {
      console.error(`[speech] Chatterbox does not run on ${candidate}.`, error);
      if (candidate === devices.at(-1) && !voice) throw error;
    } finally {
      await opened?.close();
    }
  }
  if (speed < minSpeed) throw new Error(`This computer makes it at only ${speed.toFixed(1)} times the speed of speech.`);

  return {
    note: `${device === "webgpu" ? "graphics card" : "processor"}, ${speed.toFixed(1)}x`,
    async say(text, _voice, mood) {
      return toWav(level(trimSilence(await voice!.say(script(text), mood), /[.!?]["')]*\s*$/.test(text))), RATE);
    },
  };
};
