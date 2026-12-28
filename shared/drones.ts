/** Messages the drone terminals exchange with the HUD. */

export type DroneKind = "claude" | "shell";

/**
 * online:   the process is up and has printed something in the last moment
 * idle:     the process is up and quiet, usually waiting for input
 * stopping: a stop was requested and the process has not gone yet
 * offline:  the process has ended
 */
export type DroneStatus = "online" | "idle" | "stopping" | "offline";

export interface DroneInfo {
  id: string;
  /** For example "DRONE-01 // CLAUDE CODE". */
  name: string;
  kind: DroneKind;
  cwd: string;
  status: DroneStatus;
  startedAt: number;
  exitCode: number | null;
  /** True when this machine could not load real terminals, so the drone takes one line at a time. */
  limited: boolean;
}

export type DroneClientMessage =
  | { type: "drone.deploy"; kind: DroneKind; cwd?: string; cols?: number; rows?: number }
  | { type: "drone.attach"; id: string }
  | { type: "drone.input"; id: string; data: string }
  | { type: "drone.resize"; id: string; cols: number; rows: number }
  | { type: "drone.stop"; id: string }
  | { type: "drone.remove"; id: string }
  | { type: "drone.standDown" };

export type DroneServerMessage =
  | { type: "drone.list"; drones: DroneInfo[] }
  | { type: "drone.deployed"; id: string }
  /** Everything still held in the scrollback. `seq` is the last chunk included. */
  | { type: "drone.replay"; id: string; data: string; seq: number }
  | { type: "drone.output"; id: string; data: string; seq: number }
  | { type: "drone.stoodDown"; stopped: number; failed: number }
  | { type: "drone.error"; message: string };

const str = (v: unknown): v is string => typeof v === "string";
const size = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 1000;

/** Returns null for anything that is not a well-formed drone message. */
export function parseDroneMessage(raw: unknown): DroneClientMessage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const m = raw as Record<string, unknown>;
  switch (m.type) {
    case "drone.deploy":
      if (m.kind !== "claude" && m.kind !== "shell") return null;
      if (m.cwd !== undefined && !str(m.cwd)) return null;
      if (m.cols !== undefined && !size(m.cols)) return null;
      if (m.rows !== undefined && !size(m.rows)) return null;
      return { type: m.type, kind: m.kind, cwd: m.cwd, cols: m.cols, rows: m.rows } as DroneClientMessage;
    case "drone.input":
      return str(m.id) && str(m.data) ? { type: m.type, id: m.id, data: m.data } : null;
    case "drone.resize":
      return str(m.id) && size(m.cols) && size(m.rows)
        ? { type: m.type, id: m.id, cols: m.cols, rows: m.rows }
        : null;
    case "drone.attach":
    case "drone.stop":
    case "drone.remove":
      return str(m.id) ? { type: m.type, id: m.id } : null;
    case "drone.standDown":
      return { type: m.type };
    default:
      return null;
  }
}
