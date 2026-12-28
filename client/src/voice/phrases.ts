/** "edit" and "eat it" are common mishearings, so they only count after "hey". */
const NAME = /^\s*(?:hey[\s,]+(?:edith|edyth|edit|eat it|e[.\s]*d[.\s]*i[.\s]*t[.\s]*h)|edith|edyth|e\.?\s?d\.?\s?i\.?\s?t\.?\s?h)\b[.,!?:\s]*/i;

/** Nobody has to say "EDITH" first, but set phrases such as "scan this" also work when they do. */
export const withoutName = (text: string): string => text.replace(NAME, "").trim();

const STAND_DOWN = /^(?:please )?(?:stand down|turn off|shut down|recall|stop) (?:all )?(?:of )?(?:the |my )?drones(?: now| please)?$/;

/**
 * The kill switch phrase. The whole sentence has to match, so "don't stand down the drones" or a longer
 * question about drones does not set it off.
 */
export function isStandDown(text: string): boolean {
  const said = withoutName(text).toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
  return STAND_DOWN.test(said);
}
