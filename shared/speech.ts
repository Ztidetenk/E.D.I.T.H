/** E.D.I.T.H.'s natural voices. They are made on this machine, by the server. */

export const NATURAL_VOICES = [
  { id: "velvet", name: "Velvet", detail: "acts her moods" },
  { id: "bella", name: "Bella", detail: "American" },
  { id: "heart", name: "Heart", detail: "American" },
  { id: "nicole", name: "Nicole", detail: "low and slow" },
  { id: "emma", name: "Emma", detail: "British" },
] as const;
export type NaturalVoiceId = (typeof NATURAL_VOICES)[number]["id"];

export const VOICE_DOWNLOAD_MB = 330;
/** The model that lets Velvet act. Without it she still speaks, only flatter. */
export const ACTING_DOWNLOAD_MB = 1020;

export type SpeechStatus =
  /** The voice model has not been downloaded. Nothing is fetched until the operator asks. */
  | { state: "absent"; error: string | null }
  | { state: "downloading"; percent: number }
  /** On disk and being read into memory. */
  | { state: "loading" }
  | { state: "ready"; note?: string };

export interface SpeechStatusMessage {
  type: "speech.status";
  status: SpeechStatus;
  /** The larger model that lets Velvet act. */
  acting: SpeechStatus;
}
/** HUD -> server. Audio itself comes from POST /api/speech, which takes { text, voice, mood? } and returns a WAV file. */
export interface SpeechDownload {
  type: "speech.download";
}

/** Sounds that Claude can write into a spoken line, such as "[sigh]". Velvet makes them, and nobody sees them. */
export const SOUNDS = ["laugh", "chuckle", "sigh", "gasp", "groan", "sniff"] as const;
const LIKE: Record<string, (typeof SOUNDS)[number]> = { giggle: "chuckle", snicker: "chuckle", scoff: "sigh", exhale: "sigh", inhale: "gasp" };
const STAGE = /(\[|\*|\()([a-z]+(?: [a-z]+)?)(?:\]|\*|\))(?!\()/gi;

/** The sounds as Velvet's model knows them: "*sighs*" and "[Sighs softly]" become "[sigh]". */
export function tidySounds(text: string): string {
  return text.replace(STAGE, (all, open: string, words: string) => {
    const word = words.toLowerCase().split(" ").find((w) => /^(?:laugh|chuckl|sigh|gasp|groan|sniff|giggl|snicker|scoff|exhal|inhal)(?:e?s|e|ing)?$/.test(w));
    // Any other word in square brackets is a stage direction that no voice should read out.
    if (!word) return open === "[" ? "" : all;
    const stem = word.replace(/(?:ing|s)$/, "");
    const sound = [...SOUNDS, ...Object.keys(LIKE)].find((s) => s === stem || s === `${stem}e`);
    return sound ? `[${LIKE[sound] ?? sound}]` : all;
  });
}

const SOUND = `\\[(?:${SOUNDS.join("|")})\\]`;
const SOUND_AND_GAP = new RegExp(`\\s*${SOUND}(?=[.,!?;:]|\\s*$)|${SOUND}\\s*`, "gi");
export function withoutSounds(text: string): string {
  return text.replace(SOUND_AND_GAP, "");
}

/**
 * Voices spell out sounds that are no words: "Mmm" as "em em em", "W-wait" as "double-u wait".
 * This writes them the way they should sound. The subtitles keep the original.
 */
export function speakable(text: string): string {
  return text
    .replace(/\u2026/g, "...")
    .replace(/\b(?:m{2,}|hm+|hmph)\b/gi, (sound) => (/^[A-Z]/.test(sound) ? "Hmm" : "hmm"))
    .replace(/\b(?:tch|tsk|pff+t?)\b/gi, (sound) => (/^[A-Z]/.test(sound) ? "Ugh" : "ugh"))
    // "I-it's": a vowel said twice only sounds like another word.
    .replace(/\b([aeiou])-(?=\1[a-z])/gi, "")
    .replace(/\b([b-df-hj-np-tv-z]|th|sh|ch|wh)-(?=\1)/gi, "$1uh, ");
}
