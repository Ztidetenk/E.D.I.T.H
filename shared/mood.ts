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

const MOOD_TAG = new RegExp(`<mood>\\s*(${MOODS.join("|")})\\s*</mood>[ \\t]*`, "gi");

/** The last whole mood tag in a text, or null. */
export function lastMood(text: string): Mood | null {
  return ([...text.matchAll(MOOD_TAG)].at(-1)?.[1]?.toUpperCase() as Mood | undefined) ?? null;
}

export function stripMood(text: string): string {
  return text.replace(MOOD_TAG, "");
}
