import type { GateServerMessage, PendingConfirmation } from '@edith/shared/gate';

/** Applies a server message to the queue. Oldest first: only the first one is shown. */
export function gateReducer(
  pending: PendingConfirmation[],
  message: GateServerMessage | { type: 'disconnected' },
): PendingConfirmation[] {
  switch (message.type) {
    case 'gate.snapshot':
      return message.pending;
    case 'gate.pending':
      return pending.some((item) => item.id === message.confirmation.id)
        ? pending
        : [...pending, message.confirmation];
    case 'gate.resolved':
      return pending.filter((item) => item.id !== message.id);
    case 'disconnected':
      // The server sends a fresh snapshot after reconnecting.
      return [];
  }
}

export function isGateMessage(message: { type: string }): message is GateServerMessage {
  return ['gate.snapshot', 'gate.pending', 'gate.resolved'].includes(message.type);
}
