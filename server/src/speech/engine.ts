/** Runs in a process of its own. Making speech blocks the thread it runs on, which would freeze the whole server. */

import type { Mood } from "@edith/shared/mood";
import type { NaturalVoiceId } from "@edith/shared/speech";
import { loadKokoro, type Synthesizer } from "./kokoro.ts";

export type EngineRequest = { type: "load"; dir: string } | { type: "say"; id: number; text: string; voice: NaturalVoiceId; mood?: Mood };
export type EngineReply =
  | { type: "percent"; percent: number }
  | { type: "loaded" }
  | { type: "loadFailed"; message: string }
  | { type: "audio"; id: number; wav: Uint8Array }
  | { type: "sayFailed"; id: number; message: string };

const reply = (message: EngineReply) => void process.send?.(message);
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
let voice: Synthesizer | null = null;

process.on("message", async (request: EngineRequest) => {
  if (request.type === "load") {
    try {
      voice = await loadKokoro(request.dir, (percent) => reply({ type: "percent", percent }));
      reply({ type: "loaded" });
    } catch (error) {
      reply({ type: "loadFailed", message: reason(error) });
    }
    return;
  }
  try {
    if (!voice) throw new Error("The voice model is not loaded.");
    reply({ type: "audio", id: request.id, wav: await voice.say(request.text, request.voice, request.mood) });
  } catch (error) {
    reply({ type: "sayFailed", id: request.id, message: reason(error) });
  }
});

// The server is gone, however it ended.
process.on("disconnect", () => process.exit());
