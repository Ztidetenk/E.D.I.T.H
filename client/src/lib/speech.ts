const HUD_TAG = /<hud>([\s\S]*?)<\/hud>/gi;

/** Up to `max` sentences of plain text. */
function firstSentences(text: string, max: number): string {
  const plain = text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/^\s*(#{1,6}|[-*>]|\d+\.)\s+/gm, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  // A sentence ends at . ! or ? followed by a space, so "app.ts" stays whole.
  return plain.split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/).slice(0, max).join(" ");
}

/**
 * The short line E.D.I.T.H. shows (and later speaks). Uses the reply's <hud>
 * tag when there is one, otherwise the opening sentences of the reply.
 * Capped at 2 sentences, as CONTEXT.md 3.1 asks.
 */
export function hudLine(reply: string, max = 2): string {
  const tagged = [...reply.matchAll(HUD_TAG)].map((m) => m[1]).join(" ");
  return firstSentences(tagged.trim() || stripHudTags(reply), max);
}

/**
 * What is left to say when a reply is complete, given the last line spoken while it came in. A reply
 * without its own <hud> line still gets spoken, even after an earlier "Searching.".
 */
export function unspokenLine(reply: { hud?: string | null; text?: string }, spoken: string): string {
  if (spoken && reply.hud?.endsWith(spoken)) return "";
  return hudLine(reply.hud ?? reply.text ?? "");
}

/** The full reply for the Intel Log, without the <hud> markup itself. */
export function stripHudTags(reply: string): string {
  return reply
    .replace(HUD_TAG, "$1")
    .replace(/<\/?hud>/gi, "")
    .replace(/<\/?h?u?d?$/i, "") // a tag still arriving at the end of a stream
    .trim();
}
