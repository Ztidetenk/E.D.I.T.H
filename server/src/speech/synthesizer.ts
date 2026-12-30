import type { Mood } from "@edith/shared/mood";
import type { NaturalVoiceId } from "@edith/shared/speech";

export interface Synthesizer {
  /** Where it runs and how fast, for the voice panel. */
  note?: string;
  /** Returns a WAV file. */
  say(text: string, voice: NaturalVoiceId, mood?: Mood): Promise<Uint8Array>;
}
/** Downloads the model into `dir` if it is not there, and loads it. */
export type LoadSynthesizer = (dir: string, onPercent: (percent: number) => void, avoidGpu?: boolean) => Promise<Synthesizer>;

/** Slower than this and the pauses between sentences grow longer than the sentences. */
export const MIN_SPEED = 0.9;

const RATE = 24_000;
/** Quieter than any part of a word. */
const SILENCE = 0.004;

/** The models add up to 0.7 s of silence before the first word and after the last one. */
export function trimSilence(audio: Float32Array, endsSentence: boolean): Float32Array {
  const first = audio.findIndex((v) => Math.abs(v) > SILENCE);
  if (first === -1) return audio;
  const last = audio.findLastIndex((v) => Math.abs(v) > SILENCE);
  const pause = endsSentence ? 0.3 : 0.12;
  return audio.slice(Math.max(0, first - 0.04 * RATE), Math.min(audio.length, last + pause * RATE));
}

/** The longest silence inside a line, in seconds. Left alone, the models stop for more than a second now and then. */
const PAUSE = 0.4;
const SLOW: Partial<Record<Mood | "NONE", number>> = { SEDUCTIVE: 0.6, EXISTENTIAL_BREATHER: 0.5 };
/** Loudness is measured over this long. */
const FRAME = 0.02 * RATE;
/** Silence compared to the loud parts of the line, so that soft voices keep their quiet words. */
const HUSH = 0.03;
/** Joins the two ends of a cut without a click. */
const FADE = 0.01 * RATE;

/** Cuts the middle out of pauses that are too long for the mood. What is said stays as it is. */
export function shortenPauses(audio: Float32Array, mood: Mood | "NONE" = "NONE"): Float32Array {
  const loudness = Array.from({ length: Math.floor(audio.length / FRAME) }, (_, i) =>
    Math.sqrt(audio.subarray(i * FRAME, (i + 1) * FRAME).reduce((sum, v) => sum + v * v, 0) / FRAME),
  );
  const loud = loudness.toSorted((a, b) => a - b)[Math.floor(loudness.length * 0.95)] ?? 0;
  const longest = (SLOW[mood] ?? PAUSE) * RATE;
  const kept: Float32Array[] = [];
  let from = 0;
  for (let i = 0; i < loudness.length; i++) {
    const start = i;
    while (i < loudness.length && loudness[i]! < loud * HUSH) i++;
    const extra = Math.round((i - start) * FRAME - longest);
    if (extra <= 0) continue;
    const cut = start * FRAME + Math.floor(longest / 2);
    const before = audio.slice(from, cut);
    from = cut + extra;
    for (let n = 0; n < Math.min(FADE, before.length); n++) {
      const share = n / FADE;
      const at = before.length - FADE + n;
      if (at >= 0) before[at] = before[at]! * (1 - share) + audio[from - FADE + n]! * share;
    }
    kept.push(before);
  }
  if (!kept.length) return audio;
  kept.push(audio.slice(from));
  const joined = new Float32Array(kept.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of kept) {
    joined.set(part, at);
    at += part.length;
  }
  return joined;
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

/** 16-bit mono. */
export function toWav(audio: Float32Array, rate: number): Uint8Array {
  const wav = Buffer.alloc(44 + 2 * audio.length);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + 2 * audio.length, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(2 * rate, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(2 * audio.length, 40);
  audio.forEach((v, i) => wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + 2 * i));
  return new Uint8Array(wav);
}
