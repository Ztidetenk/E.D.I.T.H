import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Mood } from "@edith/shared/mood";
import type { NaturalVoiceId } from "@edith/shared/speech";

const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";
const STYLE_SIZE = 256;
const MAX_STYLE = 509;
const RATE = 24_000;
/** Quieter than any part of a word. */
const SILENCE = 0.004;

/** The model adds about 0.4 s of silence before the first word and 0.7 s after the last one. */
export function trimSilence(audio: Float32Array, endsSentence: boolean): Float32Array {
  const first = audio.findIndex((v) => Math.abs(v) > SILENCE);
  if (first === -1) return audio;
  const last = audio.findLastIndex((v) => Math.abs(v) > SILENCE);
  const pause = endsSentence ? 0.3 : 0.12;
  return audio.slice(Math.max(0, first - 0.04 * RATE), Math.min(audio.length, last + pause * RATE));
}

/** Each voice is one Kokoro preset or a weighted mix of them. Kokoro and its presets are Apache 2.0. */
export const RECIPES: Record<NaturalVoiceId, { mix: Record<string, number>; speed: number }> = {
  velvet: { mix: { af_bella: 0.6, af_nicole: 0.4 }, speed: 0.95 },
  bella: { mix: { af_bella: 1 }, speed: 0.92 },
  heart: { mix: { af_heart: 1 }, speed: 0.95 },
  nicole: { mix: { af_nicole: 1 }, speed: 1.05 },
  emma: { mix: { bf_emma: 1 }, speed: 0.92 },
};

/**
 * `rate` multiplies the voice's own speed. The model has no pitch setting, so `pitch` plays the audio
 * faster or slower and the model speaks slower or faster to make up for it. That moves the whole voice,
 * so these steps are smaller than the ones for the browser's voices.
 */
export const DELIVERY: Record<Mood, { rate: number; pitch: number }> = {
  TSUNDERE: { rate: 1.06, pitch: 1.025 },
  PROUD: { rate: 1.02, pitch: 1.04 },
  ANNOYED: { rate: 1.14, pitch: 1 },
  FLUSTERED: { rate: 1.16, pitch: 1.06 },
  SEDUCTIVE: { rate: 0.82, pitch: 0.95 },
};
const PLAIN = { rate: 1, pitch: 1 };

/** Velvet for SEDUCTIVE: the same two presets, mostly the breathy one. Picked by ear. */
const SOFT_VELVET = "velvet, softer";
const SOFT_MIX = { af_bella: 0.15, af_nicole: 0.85 };

export interface Synthesizer {
  /** Returns a WAV file. */
  say(text: string, voice: NaturalVoiceId, mood?: Mood): Promise<Uint8Array>;
}
export type LoadSynthesizer = (cacheDir: string, onPercent: (percent: number) => void) => Promise<Synthesizer>;

/** Loads the model, downloading it into `cacheDir` first if it is not there. */
export const loadKokoro: LoadSynthesizer = async (cacheDir, onPercent) => {
  // Loaded only when needed, because these packages are large.
  const [{ env, Tensor }, { KokoroTTS }] = await Promise.all([import("@huggingface/transformers"), import("kokoro-js")]);
  env.cacheDir = cacheDir;
  const tts = await KokoroTTS.from_pretrained(MODEL, {
    dtype: "fp32",
    device: "cpu",
    progress_callback: (p) => {
      if (p.status === "progress" && p.file.endsWith(".onnx")) onPercent(Math.floor(p.progress));
    },
  });

  const presets = path.join(path.dirname(fileURLToPath(import.meta.resolve("kokoro-js"))), "../voices");
  const styles = new Map<string, Float32Array>();
  const mixes = Object.entries(RECIPES).map(([id, { mix }]) => [id, mix] as const);
  for (const [id, mix] of [...mixes, [SOFT_VELVET, SOFT_MIX] as const]) {
    let sum: Float32Array | null = null;
    for (const [preset, weight] of Object.entries(mix)) {
      const values = new Float32Array(new Uint8Array(await readFile(path.join(presets, `${preset}.bin`))).buffer);
      sum ??= new Float32Array(values.length);
      for (let i = 0; i < values.length; i++) sum[i]! += values[i]! * weight;
    }
    styles.set(id, sum!);
  }

  // kokoro-js only knows its own presets. It turns text into tokens, and then this uses the mixed style.
  let current = "velvet";
  const original = tts.generate_from_ids.bind(tts);
  type AudioClass = new (audio: Float32Array, rate: number) => Awaited<ReturnType<typeof original>>;
  const { constructor: RawAudio } = await original(tts.tokenizer("a", { truncation: true }).input_ids, { voice: "af_heart" });
  tts.generate_from_ids = async (ids, { speed = 1 } = {}) => {
    // The style depends on the length of the sentence.
    const start = STYLE_SIZE * Math.min(Math.max(ids.dims.at(-1)! - 2, 0), MAX_STYLE);
    const style = styles.get(current)!.slice(start, start + STYLE_SIZE);
    const { waveform } = await tts.model({
      input_ids: ids,
      style: new Tensor("float32", style, [1, STYLE_SIZE]),
      speed: new Tensor("float32", [speed], [1]),
    });
    return new (RawAudio as AudioClass)(waveform.data, RATE);
  };

  return {
    // SpeechService calls this for one sentence at a time, so `current` cannot change halfway.
    async say(text, voice, mood) {
      current = voice === "velvet" && mood === "SEDUCTIVE" ? SOFT_VELVET : voice;
      const { rate, pitch } = mood ? DELIVERY[mood] : PLAIN;
      const { mix, speed } = RECIPES[voice];
      const accent = Object.keys(mix)[0] as "af_heart";
      const spoken = await tts.generate(text, { voice: accent, speed: (speed * rate) / pitch });
      return new Uint8Array(new (RawAudio as AudioClass)(trimSilence(spoken.audio, /[.!?]["')]*\s*$/.test(text)), Math.round(RATE * pitch)).toWav());
    },
  };
};
