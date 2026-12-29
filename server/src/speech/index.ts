import path from "node:path";
import { fileURLToPath } from "node:url";
import { json } from "express";
import { isMood } from "@edith/shared/mood";
import { NATURAL_VOICES, type NaturalVoiceId, type SpeechStatus, type SpeechStatusMessage } from "@edith/shared/speech";
import type { ServerModule } from "../modules.ts";
import { engineLoader } from "./engineProcess.ts";
import { SpeechService } from "./speechService.ts";

const MODEL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../.edith/voice");
const MAX_TEXT = 600;

/** Text for the voice stays on this machine. The only outside request is the one-time model download. */
export const speech: ServerModule = ({ app, hub, access }) => {
  const message = (status: SpeechStatus): SpeechStatusMessage => ({ type: "speech.status", status });
  const engine = engineLoader();
  const service = new SpeechService(MODEL_DIR, engine.load, (status) => hub.broadcast(message(status)));
  void service.start();

  hub.onConnect((client) => client.send(message(service.status)));
  hub.handle("speech", (request) => {
    if (request.type !== "speech.download") throw new Error(`Unknown message type "${request.type}".`);
    void service.download();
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
      const wav = await service.say(text, voice as NaturalVoiceId, cancelled.signal, isMood(mood) ? mood : undefined);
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

  return () => engine.stop();
};
