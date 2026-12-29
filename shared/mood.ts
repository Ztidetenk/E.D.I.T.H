/** E.D.I.T.H.'s mood, and the switch that turns her personality off. */

export const MOODS = ["TSUNDERE", "PROUD", "ANNOYED", "FLUSTERED", "SEDUCTIVE"] as const;
export type Mood = (typeof MOODS)[number];
export const isMood = (value: unknown): value is Mood => MOODS.includes(value as Mood);

/** TACTICAL is purely serious: no moods, no teasing, the plain voice and colours. */
export type Persona = "LIVELY" | "TACTICAL";
export const isPersona = (value: unknown): value is Persona => value === "LIVELY" || value === "TACTICAL";

/** Server -> HUD: to each new HUD, before and after each command, and whenever the mood changes in between. */
export interface MoodMessage {
  type: "edith:mood";
  mood: Mood;
  /** Why, in a few words. */
  reason: string;
  persona: Persona;
}
/** HUD -> server. */
export interface PersonaSet {
  type: "persona.set";
  persona: Persona;
}

export const GOOD_GIRL = /\b(good\s+girl|such\s+a\s+good\s+girl|my\s+good\s+girl|whose\s+good\s+girl)\b/i;

/**
 * What Claude calls each mood. A letter, because Claude kept putting the names it read into its sentences,
 * such as "Of course. FLUSTERED, and switching that off now."
 */
export const MOOD_LETTERS: Record<Mood, string> = { TSUNDERE: "A", PROUD: "B", ANNOYED: "C", FLUSTERED: "D", SEDUCTIVE: "E" };

/** Conversations from before the letters still hold the names, so Claude may copy them from there. */
const NAMES = [...MOODS, "SHARP"].join("|");
const MOOD_TAG = new RegExp(`<mood>\\s*(${NAMES}|[A-E])\\s*(?:</mood>[ \\t]*|(?=<hud>))`, "gi");

/** A label or stage direction at the start of a line: "Mood: ANNOYED.", "(flustered)", "*proud*" or "[SHARP]". */
const MOOD_LABEL = new RegExp(
  `(^|\\n|<hud>)[ \\t]*(?:\\*{0,2}(?:current )?mood\\*{0,2}:\\*{0,2}[ \\t]*\\*{0,2}(?:${NAMES})\\b\\*{0,2}[.,]?|\\((?:${NAMES})\\)|\\[(?:${NAMES})\\]|\\*{1,2}(?:${NAMES})\\*{1,2})[ \\t]*`,
  "gi",
);
/** The name as a sentence opener that says nothing: "Of course. FLUSTERED, and switching that off now." */
const MOOD_OPENER = new RegExp(`(^|<hud>|\\n|[.!?\u2026]\\s+)(?:${NAMES})\\b(?:[,;:.!\u2026\u2014-]+\\s*(?:(?:and|but|so)\\s+)?)(\\S)`, "g");
/** The name in capitals inside a sentence. In quotes or backticks it is code, so it stays. */
const MOOD_SHOUT = new RegExp(`(?<=^|[\\s(*])(?:${NAMES})(?=$|[\\s.,;:!?)*\u2026])`, "g");
const TSUNDERE_WORD = /(?<![\w"'`]|<mood>\s*)tsundere(?![\w"'`])/gi;
const CODE_BLOCK = /(```[\s\S]*?(?:```|$))/;

/** The last whole mood tag in a text, or null. */
export function lastMood(text: string): Mood | null {
  const name = [...text.matchAll(MOOD_TAG)].at(-1)?.[1]?.toUpperCase();
  if (!name) return null;
  return MOODS.find((mood) => mood === name || MOOD_LETTERS[mood] === name) ?? "TSUNDERE";
}

/**
 * The text without mood tags, and without the mood names that the operator does not want to hear.
 * Give it the whole text so far, not its own earlier result: half a name only shows once the rest is there.
 */
export function stripMood(text: string): string {
  return text
    .replace(MOOD_TAG, "")
    .split(CODE_BLOCK)
    .map((part, i) => (i % 2 ? part : withoutNames(part)))
    .join("");
}

function withoutNames(text: string): string {
  return text
    .replace(MOOD_LABEL, "$1")
    .replace(MOOD_OPENER, (_, before: string, next: string) => before + next.toUpperCase())
    .replace(TSUNDERE_WORD, "prickly")
    .replace(MOOD_SHOUT, (name) => name.toLowerCase());
}
