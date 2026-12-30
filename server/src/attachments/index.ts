import path from "node:path";
import { fileURLToPath } from "node:url";
import { raw, type Request } from "express";
import {
  type AttachmentProgress,
  isAttachmentKind,
  MAX_FILE_BYTES,
  MAX_SOUND_SECONDS,
  MAX_VIEW_BYTES,
  SOUND_RATE,
} from "@edith/shared/attachments";
import type { ServerModule } from "../modules.ts";
import { Listener } from "./listener.ts";
import { AttachmentStore } from "./store.ts";

const HOME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../.edith");
const PRUNE_EVERY = 60 * 60_000;

/**
 * Files that go along with a command. The HUD takes the pictures and the sound out of them, because the browser
 * can already decode them. Everything stays on this machine until the command is sent to Claude.
 */
export function attachmentsModule(home = HOME, listener = new Listener(path.join(home, "listening"))): ServerModule {
  return ({ app, hub, brain, access }) => {
    const store = new AttachmentStore(path.join(home, "attachments"));
    brain.attachments = store;
    // For every run, so that a later question can go back to the file.
    brain.extendLaunch(() => ({ args: ["--add-dir", store.dir] }));
    store.prune();
    const pruning = setInterval(() => store.prune(), PRUNE_EVERY).unref();

    app.post("/api/attachments", access.requireHud, async (req, res) => {
      const { name, kind } = req.query;
      if (typeof name !== "string" || !isAttachmentKind(kind)) return void res.status(400).json({ error: "Send a name and a kind." });
      if (Number(req.headers["content-length"]) > MAX_FILE_BYTES) return void res.status(413).json({ error: "The file is too large." });
      try {
        res.status(201).json({ id: await store.add(name, kind, seconds(req, "duration"), req) });
      } catch (error) {
        console.error("[attachments]", error);
        if (!res.destroyed) res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
      }
    });

    app.use("/api/attachments/:id", access.requireHud, (req, res, next) => {
      if (store.has(String(req.params.id))) next();
      else res.status(404).json({ error: "That file is no longer there." });
    });
    app.delete("/api/attachments/:id", (req, res) => {
      store.remove(req.params.id);
      res.status(204).end();
    });
    app.post("/api/attachments/:id/views", raw({ type: "image/jpeg", limit: MAX_VIEW_BYTES }), (req, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) return void res.status(400).json({ error: "Send a JPEG." });
      store.addView(req.params.id!, seconds(req, "at"), req.body);
      res.status(204).end();
    });
    app.post(
      "/api/attachments/:id/sound",
      raw({ type: "application/octet-stream", limit: 2 * SOUND_RATE * MAX_SOUND_SECONDS }),
      async (req, res) => {
        const id = req.params.id!;
        // Without a body, there was nothing to hear.
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          store.setSpeech(id, [], 0);
          return void res.json({ lines: 0 });
        }
        const sound = toFloat(req.body);
        const cancelled = new AbortController();
        res.on("close", () => cancelled.abort());
        const heard = sound.length / SOUND_RATE;
        const started = Date.now();
        try {
          const lines = await listener.transcribe(sound, cancelled.signal, (step, percent) => {
            const progress: AttachmentProgress = { type: "attachment.progress", id, step, percent };
            hub.broadcast(progress);
          });
          console.log(`[timing] listened to ${heard.toFixed(0)}s of sound in ${((Date.now() - started) / 1000).toFixed(1)}s`);
          store.setSpeech(id, lines, heard);
          res.json({ lines: lines.length });
        } catch (error) {
          if (cancelled.signal.aborted) return;
          console.error("[attachments] Could not listen:", error);
          store.setSpeech(id, "failed", heard);
          res.status(503).json({ error: error instanceof Error ? error.message : String(error) });
        }
      },
    );

    return () => {
      clearInterval(pruning);
      listener.stop();
    };
  };
}

function seconds(req: Request, key: string): number {
  const value = Number(req.query[key]);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function toFloat(pcm: Buffer): Float32Array {
  const sound = new Float32Array(pcm.length >> 1);
  for (let i = 0; i < sound.length; i++) sound[i] = pcm.readInt16LE(2 * i) / 32768;
  return sound;
}
