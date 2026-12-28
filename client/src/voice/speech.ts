/** E.D.I.T.H.'s own voice. All speech goes through speak(), so the listener knows when to ignore the microphone. */

import { NATURAL_VOICES, type NaturalVoiceId, type SpeechStatus } from "@edith/shared/speech";
import { onServerMessage, sendMessage } from "../lib/link";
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

export function isSpeaking(): boolean {
  return speaking;
}

export function onSpeakingChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const NATURAL = "natural:";
let natural: SpeechStatus = { state: "absent", error: null };
const naturalListeners = new Set<() => void>();
onServerMessage((m) => {
  if (m.type !== "speech.status") return;
  const next = m.status as SpeechStatus;
  // Asking for the download is asking for the voice, so switch to it when it arrives.
  if (natural.state === "downloading" && next.state === "ready") saveVoice(NATURAL + NATURAL_VOICES[0].id);
  natural = next;
  naturalListeners.forEach((l) => l());
});

export const naturalStatus = () => natural;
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

/** Resolves when the audio has ended or was cut off. Resolves to false when no on-device voice exists. */
export async function speak(text: string): Promise<boolean> {
  const voice = pickNatural(savedVoice());
  if (!voice || !text.trim()) return speakWithBrowser(text);
  stopSpeaking();
  const mine = ++run;
  setSpeaking(true);
  const fetchAudio = async (sentence: string) => {
    const res = await fetch("/api/speech", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: sentence, voice }),
    });
    if (!res.ok) throw new Error(`Speech failed: ${res.status}`);
    return res.blob();
  };
  // Asking for all sentences at once lets the next one be made while the first one plays.
  const parts = sentences(text).map(fetchAudio);
  for (const part of parts) part.catch(() => undefined);
  let played = false;
  try {
    for (const part of parts) {
      const audio = await part;
      if (mine !== run) return true;
      await play(audio);
      if (mine !== run) return true;
      played = true;
    }
  } catch {
    if (mine !== run) return true;
    setSpeaking(false);
    // Half a sentence repeated in another voice would be odd, so fall back only if nothing was heard.
    return played || speakWithBrowser(text);
  }
  setSpeaking(false);
  return true;
}

export function sentences(text: string): string[] {
  return (text.match(/.+?(?:[.!?]+(?=\s)|$)/gs) ?? []).flatMap((s) => s.trim().match(/.{1,500}(?:\s|$)|.{500}/gs) ?? []);
}

let player: HTMLAudioElement | null = null;
let endPlayback: (() => void) | null = null;

function play(audio: Blob): Promise<void> {
  const url = URL.createObjectURL(audio);
  const element = new Audio(url);
  player = element;
  const unfollow = followVoice(element, audio);
  return new Promise<void>((resolve, reject) => {
    endPlayback = resolve;
    element.onended = () => resolve();
    element.onerror = () => reject(new Error("The audio could not be played."));
    element.play().catch(reject);
  }).finally(() => {
    unfollow();
    URL.revokeObjectURL(url);
  });
}

function speakWithBrowser(text: string): Promise<boolean> {
  const voice = pickVoice(localVoices(), savedVoice());
  if (!voice || !text.trim()) return Promise.resolve(false);
  const mine = ++run;
  speechSynthesis.cancel();
  setSpeaking(true);
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    let quiet = 0;
    const finish = () => {
      clearInterval(watchdog);
      if (mine === run) setSpeaking(false);
      resolve(true);
    };
    // Some browsers drop the end event. Without this the listener would stay deaf.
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
  if (!speaking) return;
  run++;
  player?.pause();
  endPlayback?.();
  if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  setSpeaking(false);
}
