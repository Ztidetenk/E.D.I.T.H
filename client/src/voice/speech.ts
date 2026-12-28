/** E.D.I.T.H.'s own voice. All speech goes through speak(), so the listener knows when to ignore the microphone. */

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

/** Resolves when the sentence has ended or was cut off. Resolves to false when no on-device voice exists. */
export function speak(text: string): Promise<boolean> {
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
    u.onend = finish;
    u.onerror = finish;
    speechSynthesis.speak(u);
  });
}

export function stopSpeaking(): void {
  if (!speaking) return;
  run++;
  speechSynthesis.cancel();
  setSpeaking(false);
}
