import { MAX_SOUND_SECONDS, SOUND_RATE } from "@edith/shared/attachments";

/** Takes pictures and sound out of a file. The browser decodes them, so nothing has to be installed. */

/** Claude shrinks anything larger, and refuses more than 2000 pixels once a conversation has over 20 pictures. */
const PICTURE_SIZE = 1920;
const FRAME_SIZE = 960;
const THUMB_SIZE = 160;
const MIN_FRAMES = 4;
const MAX_FRAMES = 24;
/** A frame counts as new once any spot of a small grey copy changes by this much, out of 255. */
const CHANGE = 14;
/** A file that never opens must not hold the command back for good. */
const PATIENCE = 20_000;
/** Decoding needs the whole file in memory. */
const MAX_SOUND_FILE = 1024 ** 3;
const MAX_SOUND_DECODE = 2 * 60 * 60;

export interface Picture {
  jpeg: Blob;
  thumb: string;
}
export interface Frame extends Picture {
  at: number;
}

/** null when the browser cannot open it, as with HEIC. */
export async function readPicture(file: Blob): Promise<Picture | null> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    // An SVG can come without a size.
    const [width, height] = [image.naturalWidth || 1024, image.naturalHeight || 1024];
    return { jpeg: await toJpeg(draw(image, width, height, PICTURE_SIZE), 0.92), thumb: thumbnail(image, width, height) };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface OpenMedia {
  duration: number;
  hasPicture: boolean;
  /** Evenly spread stills. Those that look like the one before are left out. */
  frames(signal: AbortSignal, onProgress: (done: number) => void): AsyncGenerator<Frame>;
  close(): void;
}

/** null when the browser cannot play it. */
export async function openMedia(file: Blob): Promise<OpenMedia | null> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  const close = () => {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  };
  video.muted = true;
  video.preload = "auto";
  try {
    const ready = once(video, "loadeddata");
    video.src = url;
    await ready;
    if (!Number.isFinite(video.duration)) {
      // Browser recordings do not say how long they are until they were read to the end.
      const known = once(video, "durationchange");
      video.currentTime = 1e9;
      await known;
    }
  } catch {
    close();
    return null;
  }
  const { duration, videoWidth: width, videoHeight: height } = video;

  async function* frames(signal: AbortSignal, onProgress: (done: number) => void): AsyncGenerator<Frame> {
    let last: Uint8ClampedArray | null = null;
    const times = frameTimes(duration);
    for (const [i, at] of times.entries()) {
      signal.throwIfAborted();
      const there = once(video, "seeked");
      video.currentTime = at;
      await there;
      const small = draw(video, 64, 36, 64).getContext("2d")!.getImageData(0, 0, 64, 36).data;
      if (!last || differs(last, small)) {
        last = small;
        yield { at, jpeg: await toJpeg(draw(video, width, height, FRAME_SIZE), 0.8), thumb: thumbnail(video, width, height) };
      }
      onProgress((i + 1) / times.length);
    }
  }
  return { duration, hasPicture: width > 0, frames, close };
}

/** One a second in a short video, further apart in a long one. The first and the last moment are always in it. */
export function frameTimes(duration: number): number[] {
  const count = Math.min(MAX_FRAMES, Math.max(MIN_FRAMES, Math.ceil(duration) + 1));
  // The very end has no picture in many files.
  const end = Math.max(0, duration - 0.1);
  return Array.from({ length: count }, (_, i) => (end * i) / (count - 1));
}

export function differs(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  for (let i = 0; i < a.length; i += 4) {
    if (Math.abs(a[i]! + a[i + 1]! + a[i + 2]! - b[i]! - b[i + 1]! - b[i + 2]!) > 3 * CHANGE) return true;
  }
  return false;
}

/** 16-bit mono sound for the speech model. "silent" also means that there is no sound track. */
export async function readSound(file: Blob, duration: number): Promise<Int16Array<ArrayBuffer> | "silent" | "too long"> {
  if (file.size > MAX_SOUND_FILE || duration > MAX_SOUND_DECODE) return "too long";
  let buffer: AudioBuffer;
  try {
    // Decoding also converts to the rate of the context.
    buffer = await new OfflineAudioContext(1, 1, SOUND_RATE).decodeAudioData(await file.arrayBuffer());
  } catch {
    return "silent";
  }
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const sound = new Int16Array(Math.min(buffer.length, MAX_SOUND_SECONDS * SOUND_RATE));
  let peak = 0;
  for (let i = 0; i < sound.length; i++) {
    let sum = 0;
    for (const channel of channels) sum += channel[i]!;
    const value = Math.max(-1, Math.min(1, sum / channels.length));
    peak = Math.max(peak, Math.abs(value));
    sound[i] = value * 32767;
  }
  return peak < 0.01 ? "silent" : sound;
}

function once(video: HTMLVideoElement, event: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (settle: () => void) => () => {
      clearTimeout(timer);
      video.removeEventListener(event, good);
      video.removeEventListener("error", bad);
      settle();
    };
    const good = done(resolve);
    const bad = done(() => reject(video.error ?? new Error(`No "${event}" from the video.`)));
    const timer = setTimeout(bad, PATIENCE);
    video.addEventListener(event, good);
    video.addEventListener("error", bad);
  });
}

function draw(source: CanvasImageSource, width: number, height: number, longest: number): HTMLCanvasElement {
  const scale = Math.min(1, longest / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d")!;
  // JPEG has no transparency and would turn it black.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const thumbnail = (source: CanvasImageSource, width: number, height: number) =>
  draw(source, width, height, THUMB_SIZE).toDataURL("image/jpeg", 0.8);

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The picture could not be saved."))), "image/jpeg", quality),
  );
}
