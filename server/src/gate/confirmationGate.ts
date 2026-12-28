import { randomUUID } from 'node:crypto';
import { classifyCommand, type ShellDialect } from './classify.ts';
import type {
  GateAnswerMessage,
  GateDecision,
  GateOutcome,
  GateServerMessage,
  GateVia,
  PendingConfirmation,
} from '@edith/shared/gate';

export const DEFAULT_CONFIRM_WINDOW_MS = 5 * 60_000;

export interface ConfirmationRequest {
  kind: PendingConfirmation['kind'];
  action: string;
  reasons: string[];
  source: string;
  title?: string;
  note?: string;
  remember?: string | null;
  /** Aborts the request when the caller goes away, e.g. its Claude process was killed. */
  signal?: AbortSignal;
}

interface Entry {
  confirmation: PendingConfirmation;
  settle: (outcome: GateOutcome) => void;
}

/** Holds actions until the person answers. If the person wants to be asked, only an explicit confirm runs them. */
export class ConfirmationGate {
  readonly confirmWindowMs: number;
  /** Whether the person wants to be asked about this kind. Without a question, it is confirmed at once. */
  asks: (kind: PendingConfirmation['kind']) => boolean = () => true;
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<(message: GateServerMessage) => void>();
  private closed = false;

  constructor(options: { confirmWindowMs?: number } = {}) {
    this.confirmWindowMs = options.confirmWindowMs ?? DEFAULT_CONFIRM_WINDOW_MS;
  }

  /** Oldest first. The HUD should show one at a time, in this order. */
  pending(): PendingConfirmation[] {
    return [...this.entries.values()].map((entry) => entry.confirmation);
  }

  snapshot(): GateServerMessage {
    return { type: 'gate.snapshot', pending: this.pending() };
  }

  subscribe(listener: (message: GateServerMessage) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  request(request: ConfirmationRequest): Promise<GateOutcome> {
    if (this.closed) return Promise.resolve({ decision: 'abort', via: 'shutdown' });
    if (request.signal?.aborted) return Promise.resolve({ decision: 'abort', via: 'disconnected' });

    if (!this.asks(request.kind)) return Promise.resolve({ decision: 'confirm', via: 'auto' });

    const createdAt = Date.now();
    const confirmation: PendingConfirmation = {
      id: randomUUID(),
      kind: request.kind,
      ...(request.title && { title: visible(request.title) }),
      ...(request.note && { note: visible(request.note) }),
      ...(request.remember !== undefined && { remember: request.remember }),
      action: visible(request.action),
      reasons: request.reasons,
      source: request.source,
      createdAt,
      expiresAt: createdAt + this.confirmWindowMs,
    };

    return new Promise((resolve) => {
      const onDisconnect = () => this.settle(confirmation.id, 'abort', 'disconnected');
      const timer = setTimeout(
        () => this.settle(confirmation.id, 'abort', 'timeout'),
        this.confirmWindowMs,
      );
      request.signal?.addEventListener('abort', onDisconnect, { once: true });
      this.entries.set(confirmation.id, {
        confirmation,
        settle: (outcome) => {
          clearTimeout(timer);
          request.signal?.removeEventListener('abort', onDisconnect);
          resolve(outcome);
        },
      });
      this.emit({ type: 'gate.pending', confirmation });
    });
  }

  /** Returns false when the id is unknown or was already settled. */
  answer(id: string, decision: GateDecision, via: 'click' | 'voice', always = false): boolean {
    // Only a question that offered it can be allowed for good. Risky commands never do.
    if (always && (decision !== 'confirm' || !this.entries.get(id)?.confirmation.remember)) return false;
    return this.settle(id, decision, via, always);
  }

  /** Confirms what is waiting although the person no longer wants to be asked about it. */
  recheck(): void {
    for (const { id, kind } of this.pending()) if (!this.asks(kind)) this.settle(id, 'confirm', 'auto');
  }

  /** Validates and applies a raw message from a HUD socket. */
  handleMessage(message: unknown): boolean {
    if (!isGateAnswer(message)) return false;
    return this.answer(message.id, message.decision, message.via, message.always);
  }

  /** Runs `run` only if the command is harmless or the person confirms it. */
  async runCommand<T>(
    command: string,
    source: string,
    run: () => T | Promise<T>,
    dialect: ShellDialect = 'posix',
  ): Promise<{ ran: true; value: T } | { ran: false; outcome: GateOutcome }> {
    const reasons = classifyCommand(command, dialect);
    if (reasons.length === 0) return { ran: true, value: await run() };
    return this.runIfConfirmed({ kind: 'command', action: command, reasons, source }, run);
  }

  /**
   * Runs a protocol, asking first when it is marked `requireConfirmation`.
   * Confirming a protocol does not pre-approve the risky commands it leads to.
   */
  async runProtocol<T>(
    protocol: { name: string; requireConfirmation?: unknown },
    source: string,
    run: () => T | Promise<T>,
  ): Promise<{ ran: true; value: T } | { ran: false; outcome: GateOutcome }> {
    // The config is edited by hand, so a value like "true" or 1 must still ask.
    const flag = protocol.requireConfirmation;
    if (flag === undefined || flag === false) return { ran: true, value: await run() };
    return this.runIfConfirmed(
      {
        kind: 'protocol',
        action: protocol.name,
        reasons: ['This protocol is set to ask first'],
        source,
      },
      run,
    );
  }

  /** Aborts everything waiting, or only what one source is waiting on. */
  abortAll(source?: string): void {
    for (const { confirmation } of [...this.entries.values()]) {
      if (source === undefined || confirmation.source === source) {
        this.settle(confirmation.id, 'abort', 'shutdown');
      }
    }
  }

  close(): void {
    this.closed = true;
    this.abortAll();
  }

  private async runIfConfirmed<T>(request: ConfirmationRequest, run: () => T | Promise<T>) {
    const outcome = await this.request(request);
    if (outcome.decision !== 'confirm') return { ran: false as const, outcome };
    return { ran: true as const, value: await run() };
  }

  private settle(id: string, decision: GateDecision, via: GateVia, always = false): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;
    this.entries.delete(id);
    const outcome: GateOutcome = { decision, via, ...(always && { always }) };
    entry.settle(outcome);
    this.emit({ type: 'gate.resolved', id, ...outcome });
    return true;
  }

  private emit(message: GateServerMessage): void {
    for (const listener of this.listeners) {
      try {
        listener(message);
      } catch (error) {
        console.error('[gate] listener failed', error);
      }
    }
  }
}

/** Spells out characters that are invisible or reverse the text, so the person reads what will run. */
export function visible(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(
      /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g,
      (char) => `\\u{${char.charCodeAt(0).toString(16)}}`,
    );
}

function isGateAnswer(value: unknown): value is GateAnswerMessage {
  if (typeof value !== 'object' || value === null) return false;
  const message = value as Record<string, unknown>;
  return (
    message.type === 'gate.answer' &&
    typeof message.id === 'string' &&
    (message.decision === 'confirm' || message.decision === 'abort') &&
    (message.always === undefined || typeof message.always === 'boolean') &&
    (message.via === 'click' || message.via === 'voice')
  );
}
