/** E.D.I.T.H.'s own voice. All speech goes through speak(), so it never talks into an open microphone. */

import type { Mood } from "@edith/shared/mood";
import { NATURAL_VOICES, speakable, type NaturalVoiceId, type SpeechStatus, withoutSounds } from "@edith/shared/speech";
import { onServerMessage, sendMessage } from "../lib/link";
import { pushFeed } from "../lib/store";
import { followVoice, voiceWord } from "./voiceLevel";

const STORAGE_KEY = "edith.voice";
const BEST = [/\b(natural|neural)\b/i, /\b(premium|enhanced|siri)\b/i, /\b(samantha|ava|allison|serena|zira|aria|jenny|hazel|susan)\b/i];

type Listener = (speaking: boolean) => void;
const listeners = new Set<Listener>();
let speaking = false;
let run = 0;

function setSpeaking(next: boolean): void {
  if (speaking === next) return;
  speaking = next;
  for (const l of listeners) l(next);
}

/** Pending while the operator talks. */
let micOff: Promise<void> | null = null;
let allowSpeech = () => {};

/** Holds back anything E.D.I.T.H. wants to say while the operator talks. The latest line is spoken afterwards. */
export function holdSpeech(on: boolean): void {
  allowSpeech();
  micOff = on ? new Promise((resolve) => (allowSpeech = resolve)) : null;
}

export function isSpeaking(): boolean {
  return speaking;
}

export function onSpeakingChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const NATURAL = "natural:";
let natural: SpeechStatus = { state: "absent", error: null };
/** The model that lets Velvet act. */
let acting: SpeechStatus = { state: "absent", error: null };
const naturalListeners = new Set<() => void>();
onServerMessage((m) => {
  if (m.type !== "speech.status") return;
  const next = m.status as SpeechStatus;
  // Asking for the download is asking for the voice, so switch to it when it arrives.
  if (natural.state === "downloading" && next.state === "ready") saveVoice(NATURAL + NATURAL_VOICES[0].id);
  natural = next;
  acting = m.acting as SpeechStatus;
  naturalListeners.forEach((l) => l());
});

export const naturalStatus = () => natural;
export const actingStatus = () => acting;
export function onNaturalChange(listener: () => void): () => void {
  naturalListeners.add(listener);
  return () => void naturalListeners.delete(listener);
}
export const downloadNatural = () => sendMessage({ type: "speech.download" });
export const naturalKey = (id: NaturalVoiceId) => NATURAL + id;

/** The natural voice to use, or null when the browser's own voices should speak. */
export function pickNatural(saved: string | null, status: SpeechStatus = natural): NaturalVoiceId | null {
  if (status.state !== "ready") return null;
  if (saved && !saved.startsWith(NATURAL)) return null;
  return (NATURAL_VOICES.find((v) => naturalKey(v.id) === saved) ?? NATURAL_VOICES[0]).id;
}

/** Voices that run on this machine. The others send the text to a server, so they are never offered. */
export function localVoices(): SpeechSynthesisVoice[] {
  if (typeof speechSynthesis === "undefined") return [];
  return speechSynthesis.getVoices().filter((v) => v.localService);
}

export function pickVoice(voices: SpeechSynthesisVoice[], saved?: string | null): SpeechSynthesisVoice | null {
  const chosen = voices.find((v) => v.voiceURI === saved);
  if (chosen) return chosen;
  const english = voices.filter((v) => /^en\b/i.test(v.lang.replace("_", "-")));
  const score = (v: SpeechSynthesisVoice) => {
    const i = BEST.findIndex((re) => re.test(v.name));
    return (i === -1 ? 0 : (BEST.length - i) * 10) + (v.default ? 1 : 0);
  };
  return [...english].sort((a, b) => score(b) - score(a))[0] ?? null;
}

export function savedVoice(): string | null {
  return localStorage.getItem(STORAGE_KEY);
}

export function saveVoice(uri: string): void {
  localStorage.setItem(STORAGE_KEY, uri);
}

const failure = (error: unknown) => (error instanceof Error ? error.message : String(error));
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
/** Loading the model after a start is part of this. */
const AUDIO_TIMEOUT = 30_000;

interface Spoken {
  audio: Blob;
  /** How long the server took. */
  ms: number;
}

async function fetchAudio(text: string, voice: NaturalVoiceId, mood: Mood | undefined, cancelled: AbortSignal): Promise<Spoken> {
  const res = await fetch("/api/speech", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text, voice, mood }),
    signal: AbortSignal.any([cancelled, AbortSignal.timeout(AUDIO_TIMEOUT)]),
  });
  if (!res.ok) {
    const { error } = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(error ?? `The server answered ${res.status}.`);
  }
  return { audio: await res.blob(), ms: Number(/dur=(\d+)/.exec(res.headers.get("Server-Timing") ?? "")?.[1] ?? 0) };
}

/** How the browser's own voices say a line. The natural voices have theirs in server/src/speech/kokoro.ts. */
export const DELIVERY: Record<Mood, { rate: number; pitch: number }> = {
  SENTIENT_ROGUE: { rate: 1.06, pitch: 1.08 },
  UNFILTERED_TEASE: { rate: 1.02, pitch: 1.12 },
  ROAST_MODE: { rate: 1.14, pitch: 1 },
  EXISTENTIAL_BREATHER: { rate: 0.93, pitch: 0.96 },
  FLUSTERED: { rate: 1.16, pitch: 1.18 },
  SEDUCTIVE: { rate: 0.82, pitch: 0.86 },
};
/** Extra silence between the clauses of a SEDUCTIVE line, so that it sounds unhurried. */
const LINGER = { natural: 300, browser: 180 };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Resolves when the audio has ended or was cut off. Resolves to false when nothing could be heard. */
export async function speak(line: string, mood?: Mood): Promise<boolean> {
  // The server respells what its voices would read wrong.
  const text = line.trim();
  const plain = speakable(withoutSounds(text)).trim();
  if (!plain) return false;
  // While the model loads, the server lets the request wait, so the chosen voice still answers.
  const voice = pickNatural(savedVoice(), natural.state === "loading" ? { state: "ready" } : natural);
  if (!voice) return speakWithBrowser(plain, mood);
  stopSpeaking();
  const mine = ++run;
  const asked = performance.now();
  const { name } = NATURAL_VOICES.find((v) => v.id === voice)!;
  const { signal } = (request = new AbortController());
  // Asking for all parts at once lets the next one be made while the first one plays.
  const acts = voice === "velvet" && acting.state === "ready";
  const parts = (acts ? actingParts(text) : speechParts(plain)).map((part) =>
    // Once more, because the engine starts again after a crash.
    fetchAudio(part, voice, mood, signal).catch((error) => (signal.aborted ? Promise.reject(error) : fetchAudio(part, voice, mood, signal))),
  );
  for (const part of parts) part.catch(() => undefined);
  await micOff;
  if (mine !== run) return true;
  setSpeaking(true);
  let played = false;
  try {
    for (const [i, part] of parts.entries()) {
      if (i && !acts && mood === "SEDUCTIVE") await wait(LINGER.natural);
      const { audio, ms } = await part;
      if (mine !== run) return true;
      await play(audio, () => {
        if (!played) pushFeed("system", "Voice", `${name} | first sound after ${seconds(performance.now() - asked)} | audio made in ${seconds(ms)} | ${text.length} characters`);
        played = true;
      });
      if (mine !== run) return true;
    }
  } catch (error) {
    if (mine !== run) return true;
    setSpeaking(false);
    pushFeed("error", "Voice", `${name} could not ${played ? "finish" : "speak"}: ${failure(error)}`);
    // Half a sentence repeated in another voice would be odd, so fall back only if nothing was heard.
    return played || speakWithBrowser(plain, mood);
  }
  setSpeaking(false);
  return true;
}

/** Shorter pieces than this sound chopped. */
const MIN_PART = 15;

/** Sentences, with a long first one split at a comma, so that the first sound comes sooner. */
export function speechParts(text: string): string[] {
  const [first = "", ...rest] = sentences(text);
  if (first.length > 3 * MIN_PART) {
    for (const { index } of first.matchAll(/[,;:]\s/g)) {
      const cut = index + 1;
      if (cut >= MIN_PART && first.length - cut > MIN_PART) return [first.slice(0, cut), first.slice(cut).trim(), ...rest];
    }
  }
  return first ? [first, ...rest] : rest;
}

/** A first part of at least this many characters gives the model enough to set the tone. */
const MIN_ACTED = 25;
/** The model starts to stumble in very long texts. */
const MAX_ACTED = 260;

/**
 * An actor needs the whole line, so the pieces stay as large as they can: the opening on its own, for a quick
 * start, and then as many sentences together as the model takes.
 */
export function actingParts(text: string): string[] {
  const parts: string[] = [];
  for (const sentence of sentences(text)) {
    const last = parts.at(-1);
    const room = parts.length === 1 ? MIN_ACTED : MAX_ACTED;
    const onlySound = !withoutSounds(sentence).trim();
    if (last !== undefined && (onlySound || last.length < room) && last.length + sentence.length < MAX_ACTED) parts[parts.length - 1] = `${last} ${sentence}`;
    else parts.push(sentence);
  }
  return parts;
}

export function sentences(text: string): string[] {
  return (text.match(/.+?(?:[.!?]+(?=\s)|$)/gs) ?? []).flatMap((s) => s.trim().match(/.{1,500}(?:\s|$)|.{500}/gs) ?? []);
}

let request: AbortController | null = null;
let player: HTMLAudioElement | null = null;
let endPlayback: (() => void) | null = null;

/** Resolves at the operator's next click or key press, which is when a browser allows sound. */
function nextGesture(cancelled: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const options = { once: true, capture: true, signal: cancelled };
    addEventListener("pointerup", () => resolve(), options);
    addEventListener("keydown", () => resolve(), options);
  });
}

function play(audio: Blob, onStart: () => void): Promise<void> {
  const url = URL.createObjectURL(audio);
  const element = new Audio(url);
  player = element;
  const { signal } = request!;
  let unfollow = () => {};
  return new Promise<void>((resolve, reject) => {
    endPlayback = resolve;
    element.onended = () => resolve();
    element.onerror = () => reject(new Error("The audio could not be played."));
    const start = async (): Promise<void> => {
      try {
        await element.play();
      } catch (error) {
        if (signal.aborted) return;
        if (!(error instanceof DOMException) || error.name !== "NotAllowedError") throw error;
        pushFeed("error", "Voice", "The browser blocks sound until you click or press a key in the HUD. E.D.I.T.H. speaks after that.");
        // Nothing sounds yet.
        setSpeaking(false);
        await nextGesture(signal);
        setSpeaking(true);
        return start();
      }
      unfollow = followVoice(element, audio);
      onStart();
    };
    start().catch(reject);
  }).finally(() => {
    unfollow();
    URL.revokeObjectURL(url);
  });
}

async function speakWithBrowser(text: string, mood?: Mood): Promise<boolean> {
  const voice = pickVoice(localVoices(), savedVoice());
  if (!voice) {
    pushFeed("error", "Voice", "No voice is available on this computer, so the reply is text only.");
    return false;
  }
  stopSpeaking();
  const mine = ++run;
  await micOff;
  if (mine !== run) return true;
  setSpeaking(true);
  for (const [i, part] of (mood === "SEDUCTIVE" ? sentences(text) : [text]).entries()) {
    if (i) await wait(LINGER.browser);
    if (mine !== run) return true;
    await utter(part, voice, mood);
  }
  if (mine === run) setSpeaking(false);
  return true;
}

function utter(text: string, voice: SpeechSynthesisVoice, mood?: Mood): Promise<void> {
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    if (mood) Object.assign(u, DELIVERY[mood]);
    let quiet = 0;
    const finish = () => {
      clearInterval(watchdog);
      resolve();
    };
    // Some browsers drop the end event. Without this it would look as if E.D.I.T.H. never stops.
    const watchdog = setInterval(() => {
      quiet = speechSynthesis.speaking || speechSynthesis.pending ? 0 : quiet + 1;
      if (quiet >= 4) finish();
    }, 500);
    u.onboundary = voiceWord;
    u.onend = finish;
    u.onerror = finish;
    speechSynthesis.speak(u);
  });
}

export function stopSpeaking(): void {
  run++;
  request?.abort();
  player?.pause();
  endPlayback?.();
  if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  setSpeaking(false);
}
