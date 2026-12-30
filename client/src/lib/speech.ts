import { takeMemories } from "@edith/shared/mind";
import { stripMood, takeThought } from "@edith/shared/mood";
import { withoutSounds } from "@edith/shared/speech";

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
  // A sentence ends at . ! or ? followed by a space, so "app.ts" stays whole. "..." is only a pause.
  return plain.split(/(?<=[!?]|(?<!\.)\.)\s+(?=[A-Z0-9"'])/).slice(0, max).join(" ");
}

/** A summary that Claude wrote for speaking may hold the key facts. An opening paragraph is only a guess at one. */
const SUMMARY_SENTENCES = 4;
const OPENING_SENTENCES = 2;

/** The opening sentences of a reply that has no summary of its own. */
export function hudLine(reply: string): string {
  return firstSentences(stripHudTags(reply), OPENING_SENTENCES);
}

/** What E.D.I.T.H. shows and speaks: the reply's <hud> summary, or else how the reply opens. */
export function spokenLine({ hud, text }: { hud?: string | null; text?: string }): string {
  return hud ? firstSentences(hud, SUMMARY_SENTENCES) : hudLine(text ?? "");
}

/**
 * What is left to say when a reply is complete, given the last line spoken while it came in. A reply
 * without its own <hud> line still gets spoken, even after an earlier "Searching.".
 */
export function unspokenLine(reply: { hud?: string | null; text?: string }, spoken: string): string {
  if (spoken && reply.hud?.endsWith(spoken)) return "";
  return spokenLine(reply);
}

/** The full reply for the Intel Log, without the mood, her inner monologue and the <hud> markup itself. */
export function stripHudTags(reply: string): string {
  return takeThought(stripMood(takeMemories(reply).text))
    .text
    .replace(HUD_TAG, (_, line: string) => withoutSounds(line))
    .replace(/<\/?hud>/gi, "")
    // A tag still arriving at the end of a stream.
    .replace(/<mood>[^<]*(?:<\/?\w*)?$/i, "")
    .replace(/<\/?(?:h?u?d?|mo?o?d?|th?o?u?g?h?t?|re?m?e?m?b?e?r?|fo?r?g?e?t?)$/i, "")
    .trim();
}
