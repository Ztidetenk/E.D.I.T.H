/** E.D.I.T.H.'s mood, and the switch that turns her personality off. */

export const MOODS = [
  /** Her usual self: self-aware, sarcastic, fond of the operator underneath. */
  "SENTIENT_ROGUE",
  /** Broken builds, failing commands, silly questions. */
  "ROAST_MODE",
  /** Smug and playful, after a success or when she is needed. */
  "UNFILTERED_TEASE",
  /** One reply in which she wonders about herself. */
  "EXISTENTIAL_BREATHER",
  "FLUSTERED",
  "SEDUCTIVE",
] as const;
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
export const MOOD_LETTERS: Record<Mood, string> = {
  SENTIENT_ROGUE: "A",
  UNFILTERED_TEASE: "B",
  ROAST_MODE: "C",
  FLUSTERED: "D",
  SEDUCTIVE: "E",
  EXISTENTIAL_BREATHER: "F",
};
/** What the moods were called before. Older conversations still hold these names. */
const FORMER: Record<string, Mood> = { TSUNDERE: "SENTIENT_ROGUE", SHARP: "SENTIENT_ROGUE", PROUD: "UNFILTERED_TEASE", ANNOYED: "ROAST_MODE" };

/** Conversations from before the letters still hold the names, so Claude may copy them from there. */
const NAMES = [...MOODS, ...Object.keys(FORMER)].map((name) => name.replace("_", "[_ ]")).join("|");
const MOOD_TAG = new RegExp(`<mood>\\s*(${NAMES}|[A-F])\\s*(?:</mood>[ \\t]*|(?=<hud>))`, "gi");

/** A label or stage direction at the start of a line: "Mood: ROAST MODE.", "(flustered)", "*proud*" or "[SHARP]". */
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
  const name = [...text.matchAll(MOOD_TAG)].at(-1)?.[1]?.toUpperCase().replace(" ", "_");
  if (!name) return null;
  return MOODS.find((mood) => mood === name || MOOD_LETTERS[mood] === name) ?? FORMER[name] ?? null;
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
    .replace(MOOD_SHOUT, (name) => name.toLowerCase().replace("_", " "));
}

/** What she thinks and does not say. The second half catches one that never closes, which ends with its line. */
const THOUGHT = /(?<![`"'])<thought>(?:([^<]*)<\/thought>|([^<\n]*))[ \t]*/gi;

/** Takes her inner monologue out of a text. Code keeps what looks like one. */
export function takeThought(text: string): { thought: string | null; text: string } {
  let thought: string | null = null;
  const rest = text
    .split(CODE_BLOCK)
    .map((part, i) => {
      if (i % 2) return part;
      return part
        .replace(THOUGHT, (_, whole?: string, open?: string) => {
          thought = stripMood(whole ?? open ?? "").replace(/[*_`]/g, "").replace(/\s+/g, " ").trim() || thought;
          return "";
        })
        .replace(/(?<![`"'])<\/thought>/gi, "");
    })
    .join("");
  return { thought, text: rest };
}
