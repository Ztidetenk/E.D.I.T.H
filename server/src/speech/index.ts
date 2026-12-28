import path from "node:path";
import { fileURLToPath } from "node:url";
import { json } from "express";
import { NATURAL_VOICES, type NaturalVoiceId, type SpeechStatus, type SpeechStatusMessage } from "@edith/shared/speech";
import type { ServerModule } from "../modules.ts";
import { loadKokoro } from "./kokoro.ts";
import { SpeechService } from "./speechService.ts";

const MODEL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../.edith/voice");
const MAX_TEXT = 600;

/** Text for the voice stays on this machine. The only outside request is the one-time model download. */
export const speech: ServerModule = ({ app, hub, access }) => {
  const message = (status: SpeechStatus): SpeechStatusMessage => ({ type: "speech.status", status });
  const service = new SpeechService(MODEL_DIR, loadKokoro, (status) => hub.broadcast(message(status)));
  void service.start();

  hub.onConnect((client) => client.send(message(service.status)));
  hub.handle("speech", (request) => {
    if (request.type !== "speech.download") throw new Error(`Unknown message type "${request.type}".`);
    void service.download();
  });

  app.post("/api/speech", access.requireHud, json(), async (req, res) => {
    const { text, voice } = (req.body ?? {}) as { text?: unknown; voice?: unknown };
    if (typeof text !== "string" || !text.trim() || text.length > MAX_TEXT || !NATURAL_VOICES.some((v) => v.id === voice)) {
      res.status(400).json({ error: "Send a short text and a known voice." });
      return;
    }
    try {
      const asked = Date.now();
      const wav = await service.say(text, voice as NaturalVoiceId);
      console.log(`[timing] voice: ${((Date.now() - asked) / 1000).toFixed(1)}s for ${text.length} characters`);
      res.type("audio/wav").send(Buffer.from(wav));
    } catch (error) {
      res.status(503).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });
};
