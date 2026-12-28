import { reticle } from "../lib/store";

/** Loudness readings for each second of audio. */
const RATE = 50;

async function loudness(audio: Blob): Promise<Float32Array> {
  const decoded = await new OfflineAudioContext(1, 1, 44_100).decodeAudioData(await audio.arrayBuffer());
  const samples = decoded.getChannelData(0);
  const step = Math.floor(decoded.sampleRate / RATE);
  const levels = new Float32Array(Math.ceil(samples.length / step));
  let peak = 0.05;
  for (let i = 0; i < levels.length; i++) {
    let sum = 0;
    const end = Math.min(samples.length, (i + 1) * step);
    for (let j = i * step; j < end; j++) sum += samples[j]! ** 2;
    levels[i] = Math.sqrt(sum / step);
    peak = Math.max(peak, levels[i]!);
  }
  return levels.map((v) => v / peak);
}

/**
 * Moves the core with E.D.I.T.H.'s voice. The loudness is worked out from a copy
 * of the audio, so playback itself is untouched. Returns a function that stops it.
 */
export function followVoice(element: HTMLAudioElement, audio: Blob): () => void {
  let frame = 0;
  let stopped = false;
  loudness(audio).then(
    (levels) => {
      const tick = () => {
        if (stopped) return;
        reticle.voice = levels[Math.floor(element.currentTime * RATE)] ?? 0;
        frame = requestAnimationFrame(tick);
      };
      tick();
    },
    () => undefined, // Without it the core only pulses less exactly.
  );
  return () => {
    stopped = true;
    cancelAnimationFrame(frame);
    reticle.voice = 0;
  };
}

/** The browser's own voices give no audio, only a signal at each word. */
export function voiceWord() {
  reticle.voice = 0.8;
  setTimeout(() => (reticle.voice = 0), 140);
}
