/** Messages between the Stark Protocols panel and the protocol runner. */

export interface ProtocolInfo {
  id: string;
  name: string;
  description: string;
  /** Asks on the confirmation gate before anything runs. */
  requireConfirmation: boolean;
  /** Sends a prompt to E.D.I.T.H., so it needs her to be free and logged in. */
  usesBrain: boolean;
  /** What it does, one line per step. */
  steps: string[];
}

export interface ActiveProtocol {
  id: string;
  name: string;
  phase: "confirming" | "running";
}

export type ProtocolClientMessage = { type: "protocol.trigger"; id: string } | { type: "protocol.stop" };

export interface ProtocolList {
  type: "protocol.list";
  protocols: ProtocolInfo[];
  /** Mistakes found in config/protocols.json. The entries they are about are left out. */
  problems: string[];
}

export interface ProtocolFinished {
  type: "protocol.finished";
  id: string;
  name: string;
  outcome: "done" | "aborted" | "failed";
  /** What happened, in one line. */
  message: string;
  /** The line to speak, or null when there is nothing to say. */
  hud: string | null;
  /** Output in Markdown for the Intel Log, or null when there is none. */
  text: string | null;
}

export type ProtocolServerMessage =
  | ProtocolList
  | { type: "protocol.state"; active: ActiveProtocol | null }
  | ProtocolFinished
  /** The protocol did not start. Sent only to the HUD that asked. */
  | { type: "protocol.refused"; message: string };
