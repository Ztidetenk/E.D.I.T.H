export type GateDecision = 'confirm' | 'abort';

/** Who settled a request. Everything except `click` and `voice` is an automatic abort. */
export type GateVia = 'click' | 'voice' | 'timeout' | 'disconnected' | 'shutdown' | 'auto';

export interface PendingConfirmation {
  id: string;
  /** `permission` is an ordinary question. The other two are the crimson lock. */
  kind: 'command' | 'protocol' | 'permission';
  /** What is asked, in plain words, such as `Run brain.py`. Only for `permission`. */
  title?: string;
  /** Claude's own words about the action. Not checked, so never show it without the action. */
  note?: string;
  /** What "always allow" would cover, or null when it is not offered. Only for `permission`. */
  remember?: string | null;
  /** Full command text, protocol name or file change. Always show this, never only a summary. */
  action: string;
  /** Plain-language reasons the action was flagged. */
  reasons: string[];
  /** Where it came from, such as `HUD` or `DRONE-01`. */
  source: string;
  createdAt: number;
  expiresAt: number;
}

export interface GateOutcome {
  decision: GateDecision;
  via: GateVia;
  /** The person also allowed this exact action from now on. */
  always?: boolean;
}

/** Something the person allowed from now on, and can take back. */
export interface AllowedAction {
  id: string;
  title: string;
  /** The exact command, file or address. */
  action: string;
  covers: string;
  createdAt: number;
}

/** Server to HUD. */
export type GateServerMessage =
  | { type: 'gate.snapshot'; pending: PendingConfirmation[] }
  | { type: 'gate.pending'; confirmation: PendingConfirmation }
  | ({ type: 'gate.resolved'; id: string } & GateOutcome);

/** The whole list, on connecting and after each change. */
export interface GateAllowedMessage {
  type: 'gate.allowed';
  allowed: AllowedAction[];
  ask: AskLevel;
}

/** When E.D.I.T.H. asks: `never`, only for `risky` commands and marked protocols, or for `all` new actions. */
export type AskLevel = 'never' | 'risky' | 'all';

/** HUD to server: change when E.D.I.T.H. asks. */
export interface GateAskMessage {
  type: 'gate.ask';
  ask: AskLevel;
}

/** HUD to server: take an "always allow" back. */
export interface GateForgetMessage {
  type: 'gate.forget';
  id: string;
}

/** HUD to server. The id ties an answer to the one action the person was shown. */
export interface GateAnswerMessage {
  type: 'gate.answer';
  id: string;
  decision: GateDecision;
  /** With `confirm`, for a question that offers `remember`. */
  always?: boolean;
  via: 'click' | 'voice';
}
