import path from "node:path";
import { fileURLToPath } from "node:url";
import { json } from "express";
import { isMood, type Mood } from "@edith/shared/mood";
import { NATURAL_VOICES, type NaturalVoiceId, type SpeechStatusMessage } from "@edith/shared/speech";
import type { ServerModule } from "../modules.ts";
import { engineLoader } from "./engineProcess.ts";
import { SpeechService } from "./speechService.ts";

const HOME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../.edith");
const MAX_TEXT = 600;

/** Text for the voice stays on this machine. The only outside request is the one-time model download. */
export const speech: ServerModule = ({ app, hub, access }) => {
  const message = (): SpeechStatusMessage => ({ type: "speech.status", status: service.status, acting: (backup.status.state === "absent" ? acting : backup).status });
  const tell = () => void hub.broadcast(message());
  // Each model has a process of its own, because two of them need different versions of the same native library.
  const engines = { kokoro: engineLoader("kokoro"), qwen: engineLoader("qwen"), chatterbox: engineLoader("chatterbox") };
  const service: SpeechService = new SpeechService(path.join(HOME, "voice"), engines.kokoro.load, tell);
  /** Velvet's real voice. */
  const acting: SpeechService = new SpeechService(path.join(HOME, "voice-qwen"), engines.qwen.load, tell, true);
  /** Only downloaded if the real one does not run here. */
  const backup: SpeechService = new SpeechService(path.join(HOME, "voice-acting"), engines.chatterbox.load, tell, true);

  const startActing = async () => {
    if (service.status.state !== "ready") return;
    for (const model of [acting, backup]) {
      await (model.installed ? model.start() : model.download());
      // Only a model that does not run here needs a backup. A broken download goes on another time.
      if (model.status.state === "ready" || !(model.installed || model.complete)) return;
    }
  };
  // The operator asked for the natural voices before, so Velvet gets her new model without another click. She speaks as
  // she did until it is there.
  if (service.installed) void service.start().then(startActing);

  /** Velvet acts if her model runs well here. Otherwise, or if it fails, she speaks with the small one. */
  async function make(text: string, voice: NaturalVoiceId, cancelled: AbortSignal, mood?: Mood): Promise<Uint8Array> {
    const actor = [acting, backup].find((model) => model.status.state === "ready");
    if (voice === "velvet" && actor) {
      try {
        return await actor.say(text, voice, cancelled, mood);
      } catch (error) {
        if (cancelled.aborted) throw error;
        console.error("[speech] Velvet could not act this line, so the small model speaks it.", error);
      }
    }
    return service.say(text, voice, cancelled, mood);
  }

  hub.onConnect((client) => client.send(message()));
  hub.handle("speech", (request) => {
    if (request.type !== "speech.download") throw new Error(`Unknown message type "${request.type}".`);
    void (service.status.state === "ready" ? startActing() : service.download().then(startActing));
  });

  app.post("/api/speech", access.requireHud, json(), async (req, res) => {
    const { text, voice, mood } = (req.body ?? {}) as { text?: unknown; voice?: unknown; mood?: unknown };
    if (typeof text !== "string" || !text.trim() || text.length > MAX_TEXT || !NATURAL_VOICES.some((v) => v.id === voice)) {
      res.status(400).json({ error: "Send a short text and a known voice." });
      return;
    }
    // A newer line replaces this one, so do not spend time on it.
    const cancelled = new AbortController();
    res.on("close", () => cancelled.abort());
    const asked = Date.now();
    try {
      const wav = await make(text, voice as NaturalVoiceId, cancelled.signal, isMood(mood) ? mood : undefined);
      const ms = Date.now() - asked;
      console.log(`[timing] voice: ${(ms / 1000).toFixed(1)}s for ${text.length} characters`);
      res.set("Server-Timing", `voice;dur=${ms}`).type("audio/wav").send(Buffer.from(wav));
    } catch (error) {
      if (cancelled.signal.aborted) return;
      const reason = error instanceof Error ? error.message : String(error);
      console.error(`[speech] No audio for ${text.length} characters: ${reason}`);
      res.status(503).json({ error: reason });
    }
  });

  return () => Object.values(engines).forEach((engine) => engine.stop());
};
