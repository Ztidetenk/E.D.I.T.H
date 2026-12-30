import { reticle } from "../lib/store";

/** Loudness readings for each second of audio. */
const RATE = 50;

/** What the core and her mouth follow: how loud she is, and how bright the sound is. */
interface Sound {
  levels: Float32Array;
  /** 0 for a round "oo", 1 for a hissing "s". */
  tones: Float32Array;
}

async function analyse(audio: Blob): Promise<Sound> {
  const decoded = await new OfflineAudioContext(1, 1, 44_100).decodeAudioData(await audio.arrayBuffer());
  const samples = decoded.getChannelData(0);
  const step = Math.floor(decoded.sampleRate / RATE);
  const levels = new Float32Array(Math.ceil(samples.length / step));
  const tones = new Float32Array(levels.length);
  let peak = 0.05;
  for (let i = 0; i < levels.length; i++) {
    let sum = 0;
    let change = 0;
    const end = Math.min(samples.length, (i + 1) * step);
    for (let j = i * step; j < end; j++) {
      sum += samples[j]! ** 2;
      change += (samples[j]! - (samples[j - 1] ?? 0)) ** 2;
    }
    levels[i] = Math.sqrt(sum / step);
    // The change from sample to sample against the size of the samples grows with the pitch of the sound.
    const pitch = sum > 0 ? (Math.sqrt(change / sum) * decoded.sampleRate) / (2 * Math.PI) : 0;
    tones[i] = Math.min(1, Math.max(0, Math.log2(Math.max(pitch, 1) / 300) / 3));
    peak = Math.max(peak, levels[i]!);
  }
  return { levels: levels.map((v) => v / peak), tones };
}

/**
 * Moves the core with E.D.I.T.H.'s voice. The loudness is worked out from a copy
 * of the audio, so playback itself is untouched. Returns a function that stops it.
 */
export function followVoice(element: HTMLAudioElement, audio: Blob): () => void {
  let frame = 0;
  let stopped = false;
  analyse(audio).then(
    ({ levels, tones }) => {
      const tick = () => {
        if (stopped) return;
        const at = Math.floor(element.currentTime * RATE);
        reticle.voice = levels[at] ?? 0;
        reticle.tone = tones[at] ?? 0.4;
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
  reticle.tone = Math.random();
  setTimeout(() => (reticle.voice = 0), 140);
}
