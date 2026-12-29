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
