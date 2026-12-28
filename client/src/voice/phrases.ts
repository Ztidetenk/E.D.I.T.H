/** "edit" and "eat it" are common mishearings, so they only count after "hey". */
const WAKE = /\b(?:hey[\s,]+(?:edith|edyth|edit|eat it|e[.\s]*d[.\s]*i[.\s]*t[.\s]*h)|edith|edyth|e\.?\s?d\.?\s?i\.?\s?t\.?\s?h)\b[.,!?:\s]*/i;

/** Returns what follows the wake word, "" when nothing follows, or null when the wake word is absent. */
export function afterWakeWord(text: string): string | null {
  const m = WAKE.exec(text);
  return m ? text.slice(m.index + m[0].length).trim() : null;
}

const STAND_DOWN = /^(?:please )?(?:stand down|turn off|shut down|recall|stop) (?:all )?(?:of )?(?:the |my )?drones(?: now| please)?$/;

/**
 * The kill switch phrase. The whole sentence has to match, so "don't stand down the drones" or a longer
 * question about drones does not set it off.
 */
export function isStandDown(text: string): boolean {
  const said = (afterWakeWord(text) ?? text).toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
  return STAND_DOWN.test(said);
}
