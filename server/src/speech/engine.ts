/** Runs in a process of its own. Making speech blocks the thread it runs on, which would freeze the whole server. */

import type { Mood } from "@edith/shared/mood";
import type { NaturalVoiceId } from "@edith/shared/speech";
import { loadChatterbox } from "./chatterbox.ts";
import { loadKokoro } from "./kokoro.ts";
import { loadQwen } from "./qwen.ts";
import type { Synthesizer } from "./synthesizer.ts";

const MODELS = { kokoro: loadKokoro, qwen: loadQwen, chatterbox: loadChatterbox };
export type ModelName = keyof typeof MODELS;

export type EngineRequest = { type: "load"; model: ModelName; dir: string; avoidGpu: boolean } | { type: "say"; id: number; text: string; voice: NaturalVoiceId; mood?: Mood };
export type EngineReply =
  | { type: "percent"; percent: number }
  | { type: "loaded"; note?: string }
  | { type: "loadFailed"; message: string }
  | { type: "audio"; id: number; wav: Uint8Array }
  | { type: "sayFailed"; id: number; message: string };

const reply = (message: EngineReply) => void process.send?.(message);
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
let voice: Synthesizer | null = null;

process.on("message", async (request: EngineRequest) => {
  if (request.type === "load") {
    try {
      voice = await MODELS[request.model](request.dir, (percent) => reply({ type: "percent", percent }), request.avoidGpu);
      reply({ type: "loaded", note: voice.note });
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
