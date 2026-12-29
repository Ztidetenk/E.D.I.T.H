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
 * What Claude calls each mood. It never gets to read "TSUNDERE", because it kept telling the operator that
 * that was its mood. Conversations from before this change still hold the old name, so both are understood.
 */
export const TAG_NAMES: Record<Mood, string> = {
  TSUNDERE: "SHARP",
  PROUD: "PROUD",
  ANNOYED: "ANNOYED",
  FLUSTERED: "FLUSTERED",
  SEDUCTIVE: "SEDUCTIVE",
};

const MOOD_TAG = new RegExp(`<mood>\\s*(${MOODS.join("|")}|${TAG_NAMES.TSUNDERE})\\s*(?:</mood>[ \\t]*|(?=<hud>))`, "gi");
const NAMES = [...MOODS, TAG_NAMES.TSUNDERE].join("|");
/** Her mood as a label or stage direction: "Mood: ANNOYED.", "(flustered)", "*proud*" or "[SHARP]" at the start of a line. */
const MOOD_LABEL = new RegExp(
  `(^|\\n|<hud>)[ \\t]*(?:\\*{0,2}(?:current )?mood\\*{0,2}:\\*{0,2}[ \\t]*\\*{0,2}(?:${NAMES})\\b\\*{0,2}[.,]?|\\((?:${NAMES})\\)|\\[(?:${NAMES})\\]|\\*{1,2}(?:${NAMES})\\*{1,2})[ \\t]*`,
  "gi",
);
/** The name in a sentence. Quoted or in backticks it is code, so it stays. */
const LEAKED_NAME = /(?<![\w"'`]|<mood>\s*)tsundere(?![\w"'`])/gi;

/** The last whole mood tag in a text, or null. */
export function lastMood(text: string): Mood | null {
  const name = [...text.matchAll(MOOD_TAG)].at(-1)?.[1]?.toUpperCase();
  return MOODS.find((mood) => mood === name || TAG_NAMES[mood] === name) ?? null;
}

/** The text without mood tags, and without the mood name that the operator does not want to hear. */
export function stripMood(text: string): string {
  return text.replace(MOOD_TAG, "").replace(MOOD_LABEL, "$1").replace(LEAKED_NAME, "prickly");
}
