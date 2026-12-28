import { submitCommand } from "../lib/link";
import { canCommand, getHud, subscribeHud } from "../lib/store";
import { captureFrame, getFeed, startFeed, stopFeed, type FeedKind } from "./feed";

const PROMPT: Record<FeedKind, string> = {
  camera:
    "Scan target. The attached picture is what my camera sees right now. Say what is in it, read any text you can make out, and point out anything that needs my attention.",
  screen:
    "Scan screen. The attached picture is my screen right now. Say what is on it, and if you see an error or a problem, explain it and how to fix it.",
};

/** Sends the current frame to Claude Code. Returns why it could not, or null when it was sent. */
export function scan(): string | null {
  const { kind } = getFeed();
  const frame = captureFrame();
  if (!kind || !frame) return "Open AR Vision or Screen Intel first.";
  if (!canCommand(getHud())) return "E.D.I.T.H. cannot take a command right now.";
  return submitCommand(PROMPT[kind], frame) ? null : "The scan could not be sent.";
}

export const feedOf = { orbital: null, ar: "camera", screen: "screen" } as const;

// Runs inside the click on a mode button, which is when browsers allow the screen picker.
let mode = getHud().mode;
subscribeHud(() => {
  const next = getHud().mode;
  if (next === mode) return;
  mode = next;
  const kind = feedOf[next];
  if (kind) void startFeed(kind);
  else stopFeed();
});
