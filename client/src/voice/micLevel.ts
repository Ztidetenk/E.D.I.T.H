/** Live microphone samples for the waveform and the reticle. Nothing is recorded or sent. */
export interface MicMeter {
  /** Fills the array with the newest waveform, from -1 to 1. */
  read(into: Float32Array<ArrayBuffer>): void;
  /** Loudness from 0 to 1. */
  level(): number;
  close(): void;
}

export async function openMicMeter(): Promise<MicMeter> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
  });
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  context.createMediaStreamSource(stream).connect(analyser);
  void context.resume();
  const buffer = new Float32Array(analyser.fftSize);
  return {
    read: (into) => analyser.getFloatTimeDomainData(into),
    level: () => {
      analyser.getFloatTimeDomainData(buffer);
      let sum = 0;
      for (const v of buffer) sum += v * v;
      return Math.min(1, Math.sqrt(sum / buffer.length) * 4);
    },
    close: () => {
      for (const t of stream.getTracks()) t.stop();
      void context.close();
    },
  };
}
