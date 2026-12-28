import type { Server } from "node:http";
import { type WebSocket, WebSocketServer } from "ws";
import type { Access } from "./access.ts";

export interface Message {
  type: string;
  [key: string]: unknown;
}

/** One connected HUD. */
export interface HudClient {
  send(message: { type: string }): void;
  onClose(listener: () => void): void;
}

type Handler = (message: Message, client: HudClient) => void | Promise<void>;

/** The /ws socket: sends typed messages to HUDs and routes theirs by area. */
export class Hub {
  #sockets: WebSocketServer;
  #handlers = new Map<string, Handler>();
  #connectListeners: ((client: HudClient) => void)[] = [];

  constructor(server: Server, access: Access) {
    this.#sockets = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });
    server.on("upgrade", (req, socket, head) => {
      if (req.url?.split("?")[0] !== "/ws" || !access.isHud(req)) {
        socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        return;
      }
      this.#sockets.handleUpgrade(req, socket, head, (ws) => this.#accept(ws));
    });
  }

  /** Handles every message whose type starts with `area` and a dot, such as "gate" for "gate.answer". */
  handle(area: string, handler: Handler): void {
    if (this.#handlers.has(area)) throw new Error(`"${area}" messages already have a handler.`);
    this.#handlers.set(area, handler);
  }

  /** Runs for each new HUD, for example to send it a snapshot. */
  onConnect(listener: (client: HudClient) => void): void {
    this.#connectListeners.push(listener);
  }

  broadcast(message: { type: string }): void {
    const data = JSON.stringify(message);
    for (const ws of this.#sockets.clients) if (ws.readyState === ws.OPEN) ws.send(data);
  }

  close(): void {
    for (const ws of this.#sockets.clients) ws.terminate();
    this.#sockets.close();
  }

  #accept(ws: WebSocket): void {
    const client: HudClient = {
      send: (message) => {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
      },
      onClose: (listener) => void ws.once("close", listener),
    };
    ws.on("error", (error) => console.error("[ws]", error.message));
    ws.on("message", async (data) => {
      try {
        const message = parse(data.toString());
        const handler = this.#handlers.get(message.type.split(".")[0]!);
        if (!handler) throw new Error(`Unknown message type "${message.type}".`);
        await handler(message, client);
      } catch (error) {
        client.send({ type: "error", message: error instanceof Error ? error.message : String(error) } as Message);
      }
    });
    for (const listener of this.#connectListeners) listener(client);
  }
}

function parse(data: string): Message {
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    throw new Error("Messages must be JSON.");
  }
  if (typeof value !== "object" || value === null || !("type" in value) || typeof value.type !== "string") {
    throw new Error('Messages must be objects with a "type".');
  }
  return value as Message;
}
