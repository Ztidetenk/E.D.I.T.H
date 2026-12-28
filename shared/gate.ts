export type GateDecision = 'confirm' | 'abort';

/** Who settled a request. Everything except `click` and `voice` is an automatic abort. */
export type GateVia = 'click' | 'voice' | 'timeout' | 'disconnected' | 'shutdown';

export interface PendingConfirmation {
  id: string;
  kind: 'command' | 'protocol';
  /** Full command text or protocol name. Always show this, never only a summary. */
  action: string;
  /** Plain-language reasons the action was flagged. */
  reasons: string[];
  /** Where it came from, such as `hud` or `DRONE-01`. */
  source: string;
  createdAt: number;
  expiresAt: number;
}

export interface GateOutcome {
  decision: GateDecision;
  via: GateVia;
}

/** Server to HUD. */
export type GateServerMessage =
  | { type: 'gate.snapshot'; pending: PendingConfirmation[] }
  | { type: 'gate.pending'; confirmation: PendingConfirmation }
  | ({ type: 'gate.resolved'; id: string } & GateOutcome);

/** HUD to server. The id ties an answer to the one action the person was shown. */
export interface GateAnswerMessage {
  type: 'gate.answer';
  id: string;
  decision: GateDecision;
  via: 'click' | 'voice';
}
