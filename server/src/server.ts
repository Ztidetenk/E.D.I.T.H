import { createServer } from "node:http";
import { homedir } from "node:os";
import path from "node:path";
import express from "express";
import {
  BODIES,
  type Body,
  type BrainCancel,
  type BrainError,
  type BrainPrompt,
  type CoreServerMessage,
  MAX_FRAME_LENGTH,
  type VisionFrame,
} from "@edith/shared/protocol";
import { MAX_ATTACHMENTS } from "@edith/shared/attachments";
import { isPersona } from "@edith/shared/mood";
import { isTier } from "@edith/shared/routing";
import { createAccess } from "./access.ts";
import type { Config } from "./config.ts";
import { Conversation } from "./conversation.ts";
import { EdithBrain } from "./edithBrain.ts";
import { Hub, type Message } from "./hub.ts";
import { LinkMonitor } from "./linkMonitor.ts";
import type { ServerModule } from "./modules.ts";
import { Bond } from "./bond.ts";
import { Characters } from "./mind/characters.ts";
import { connectMind, Mind } from "./mind/index.ts";
import { Memory } from "./mind/memory.ts";
import { MoodEngine } from "./moodEngine.ts";
import { pruneFrames } from "./visionFrames.ts";

export interface RunningServer {
  close(): Promise<void>;
}

export async function startServer(config: Config, modules: ServerModule[]): Promise<RunningServer> {
  const access = createAccess([config.port, config.clientPort]);
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    if (access.isLocal(req)) next();
    else res.status(403).json({ error: "E.D.I.T.H. only answers this machine." });
  });

  const http = createServer(app);
  const hub = new Hub(http, access);
  const broadcast = (message: CoreServerMessage) => hub.broadcast(message);
  const link = new LinkMonitor(config.claudeBin, config.workdir, (status) => {
    broadcast({ type: "status", status });
    brain.prepare();
  });
  const conversationFile = config.conversationFile ?? path.join(homedir(), ".edith", "conversation.json");
  const home = path.dirname(conversationFile);
  const mood = new MoodEngine(broadcast, path.join(home, "persona.json"), new Bond(path.join(home, "bond.json")));
  const mind = new Mind(new Memory(path.join(home, "memory.json")), new Characters(path.join(home, "character.json")));
  const brain: EdithBrain = new EdithBrain(
    link,
    config.workdir,
    config.operatorName,
    broadcast,
    undefined,
    new Conversation(conversationFile, config.workdir),
    mood,
    mind,
  );
  connectMind(mind, hub, () => {
    brain.dropSpares();
    brain.prepare();
  });

  app.get("/api/status", (_req, res) => void res.json(link.status));
  hub.onConnect((client) => {
    const hello: CoreServerMessage = {
      type: "hello",
      operatorName: config.operatorName,
      status: link.status,
      activeRequestId: brain.activeRequestId,
    };
    client.send(hello);
    client.send(mood.message);
  });
  hub.handle("persona", (message) => {
    if (message.type !== "persona.set") throw new Error(`Unknown message type "${message.type}".`);
    if (!isPersona(message.persona)) throw new Error("persona must be LIVELY or TACTICAL.");
    mood.setPersona(message.persona);
  });
  hub.handle("status", async () => void (await link.refresh()));
  hub.handle("brain", async (message, client) => {
    if (message.type === "brain.cancel") {
      brain.cancel(readCancel(message).requestId);
      return;
    }
    if (message.type !== "brain.prompt") throw new Error(`Unknown message type "${message.type}".`);
    const request = readPrompt(message);
    const rejection = await brain.prompt(request);
    if (rejection) {
      const error: BrainError = { type: "brain.error", requestId: request.requestId, ...rejection };
      client.send(error);
    }
  });

  const cleanups = modules.map((setUp) => setUp({ app, hub, brain, link, mood, access, config }));

  await new Promise<void>((resolve, reject) => {
    http.once("error", reject);
    http.listen(config.port, "127.0.0.1", resolve);
  });
  void link.refresh();
  pruneFrames();
  const pruning = setInterval(pruneFrames, 60_000);
  pruning.unref();

  return {
    close: async () => {
      for (const cleanup of cleanups) cleanup?.();
      brain.stop();
      link.stop();
      clearInterval(pruning);
      hub.close();
      await new Promise((resolve) => http.close(resolve));
    },
  };
}

function readPrompt(message: Message): BrainPrompt {
  const { requestId, text, sessionId, continueLatest, tier, frame, attachments, body } = message;
  if (typeof requestId !== "string" || !requestId) throw new Error("brain.prompt needs a requestId.");
  if (typeof text !== "string") throw new Error("brain.prompt needs text.");
  if (sessionId != null && typeof sessionId !== "string") throw new Error("sessionId must be a string.");
  if (attachments != null && !(Array.isArray(attachments) && attachments.length <= MAX_ATTACHMENTS && attachments.every((id) => typeof id === "string"))) {
    throw new Error(`attachments must be at most ${MAX_ATTACHMENTS} ids.`);
  }
  if (tier != null && !isTier(tier)) throw new Error("tier must be FAST, SEARCH or HEAVY.");
  return {
    type: "brain.prompt",
    requestId,
    text,
    ...(sessionId ? { sessionId } : {}),
    continueLatest: continueLatest === true,
    ...(tier ? { tier } : {}),
    classify: message.classify === true,
    ...(BODIES.includes(body as Body) ? { body: body as Body } : {}),
    ...(frame != null ? { frame: readFrame(frame) } : {}),
    ...(attachments ? { attachments: attachments as string[] } : {}),
  };
}

function readFrame(value: unknown): VisionFrame {
  const { mediaType, data } = value as Partial<Record<keyof VisionFrame, unknown>>;
  if (mediaType !== "image/jpeg" && mediaType !== "image/png" && mediaType !== "image/webp") {
    throw new Error("The vision frame must be a JPEG, PNG or WebP image.");
  }
  if (typeof data !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
    throw new Error("The vision frame must be base64 without a data: prefix.");
  }
  if (data.length > MAX_FRAME_LENGTH) throw new Error("The vision frame is too large. Send a smaller image.");
  return { mediaType, data };
}

function readCancel(message: Message): BrainCancel {
  if (typeof message.requestId !== "string") throw new Error("brain.cancel needs a requestId.");
  return { type: "brain.cancel", requestId: message.requestId };
}
