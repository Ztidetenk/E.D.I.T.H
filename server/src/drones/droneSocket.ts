import type { DroneManager } from "./droneManager.ts";
import { parseDroneMessage, type DroneServerMessage } from "@edith/shared/drones";

export interface DroneConnection {
  /** Returns true when the message was a drone message, whether or not it succeeded. */
  handle(message: unknown): boolean;
  close(): void;
}

/** Joins one HUD connection to the drones. Closing it leaves the drones running. */
export function connectDrones(
  manager: DroneManager,
  send: (message: DroneServerMessage) => void,
): DroneConnection {
  // Output goes only to connections that opened that terminal.
  const attached = new Set<string>();
  const listener = (message: DroneServerMessage) => {
    if (message.type === "drone.output" && !attached.has(message.id)) return;
    send(message);
  };
  manager.on("message", listener);
  send({ type: "drone.list", drones: manager.list() });

  const fail = (error: unknown) =>
    send({ type: "drone.error", message: error instanceof Error ? error.message : String(error) });

  return {
    handle(raw) {
      const type = (raw as { type?: unknown } | null)?.type;
      if (typeof type !== "string" || !type.startsWith("drone.")) return false;
      const m = parseDroneMessage(raw);
      if (!m) {
        fail(`Malformed message: ${type}`);
        return true;
      }
      try {
        switch (m.type) {
          case "drone.deploy": {
            const drone = manager.deploy(m.kind, m);
            send({ type: "drone.deployed", id: drone.id });
            break;
          }
          case "drone.attach": {
            const replay = manager.replay(m.id);
            attached.add(m.id);
            send({ type: "drone.replay", id: m.id, ...replay });
            break;
          }
          case "drone.input":
            manager.write(m.id, m.data);
            break;
          case "drone.resize":
            manager.resize(m.id, m.cols, m.rows);
            break;
          case "drone.stop":
            manager.stop(m.id).catch(fail);
            break;
          case "drone.remove":
            manager.remove(m.id);
            attached.delete(m.id);
            break;
          case "drone.standDown":
            manager.standDown().catch(fail);
            break;
        }
      } catch (error) {
        fail(error);
      }
      return true;
    },
    close() {
      manager.off("message", listener);
    },
  };
}
