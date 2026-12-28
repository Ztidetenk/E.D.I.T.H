import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NaturalVoiceId } from "@edith/shared/speech";

const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";
const STYLE_SIZE = 256;
const MAX_STYLE = 509;

/** Each voice is one Kokoro preset or a weighted mix of them. Kokoro and its presets are Apache 2.0. */
export const RECIPES: Record<NaturalVoiceId, { mix: Record<string, number>; speed: number }> = {
  velvet: { mix: { af_bella: 0.6, af_nicole: 0.4 }, speed: 0.95 },
  bella: { mix: { af_bella: 1 }, speed: 0.92 },
  heart: { mix: { af_heart: 1 }, speed: 0.95 },
  nicole: { mix: { af_nicole: 1 }, speed: 1.05 },
  emma: { mix: { bf_emma: 1 }, speed: 0.92 },
};

export interface Synthesizer {
  /** Returns a WAV file. */
  say(text: string, voice: NaturalVoiceId): Promise<Uint8Array>;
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
  const styles = new Map<NaturalVoiceId, Float32Array>();
  for (const [id, { mix }] of Object.entries(RECIPES) as [NaturalVoiceId, (typeof RECIPES)[NaturalVoiceId]][]) {
    let sum: Float32Array | null = null;
    for (const [preset, weight] of Object.entries(mix)) {
      const values = new Float32Array(new Uint8Array(await readFile(path.join(presets, `${preset}.bin`))).buffer);
      sum ??= new Float32Array(values.length);
      for (let i = 0; i < values.length; i++) sum[i]! += values[i]! * weight;
    }
    styles.set(id, sum!);
  }

  // kokoro-js only knows its own presets. It turns text into tokens, and then this uses the mixed style.
  let current: NaturalVoiceId = "velvet";
  const original = tts.generate_from_ids.bind(tts);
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
    return new (RawAudio as new (audio: Float32Array, rate: number) => Awaited<ReturnType<typeof original>>)(waveform.data, 24_000);
  };

  return {
    // SpeechService calls this for one sentence at a time, so `current` cannot change halfway.
    async say(text, voice) {
      current = voice;
      const { mix, speed } = RECIPES[voice];
      const accent = Object.keys(mix)[0] as "af_heart";
      return new Uint8Array((await tts.generate(text, { voice: accent, speed })).toWav());
    },
  };
};
