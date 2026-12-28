import type { FeedKind } from "./feed";

const clean = (text: string) => text.toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();

const SCAN = /^(?:please )?(?:scan (?:this|that|it|the target|target|(?:my|the|this) screen)|look at this|what am i looking at|what do you see)(?: now| please)?$/;
const MY_SCREEN = /\b(?:look at|looking at|check|read|scan|see|on) my screen\b/;

/** "Scan this" and the like. The whole sentence has to match, so "scan this repo" is an ordinary command. */
export function isScan(text: string): boolean {
  return SCAN.test(clean(text));
}

/** The command only makes sense with a picture: "look at my screen and fix this". */
export function asksToLook(text: string, live: FeedKind | null): boolean {
  if (MY_SCREEN.test(clean(text))) return live !== "camera";
  return isScan(text);
}
