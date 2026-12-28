import type { GateAnswerMessage, GateDecision, PendingConfirmation } from '@edith/shared/gate';
import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { gateReducer, isGateMessage } from './gateState';
import { GateVoice } from './gateVoice';

export interface GateConnection {
  connected: boolean;
  /** Calls the listener for every socket message and returns an unsubscribe function. */
  subscribe: (listener: (message: { type: string }) => void) => () => void;
  send: (message: GateAnswerMessage) => void;
  /** Must resolve when the audio has ended. Pass a stable function. */
  speak: (text: string) => Promise<unknown>;
}

export interface GateController {
  /** The confirmation to show. The reticle is crimson while this is set. */
  current: PendingConfirmation | null;
  waitingCount: number;
  answer: (id: string, decision: GateDecision) => void;
  /** Feed every finished spoken sentence here first. True means the gate used it. */
  onSentence: (sentence: string) => boolean;
}

export function useConfirmationGate({ connected, subscribe, send, speak }: GateConnection): GateController {
  const [pending, dispatch] = useReducer(gateReducer, []);
  const sendRef = useRef(send);
  sendRef.current = send;

  const answerVia = useCallback((id: string, decision: GateDecision, via: GateAnswerMessage['via']) => {
    // The dialog closes when the server confirms with gate.resolved, not before.
    sendRef.current({ type: 'gate.answer', id, decision, via });
  }, []);
  const voice = useMemo(() => new GateVoice((id, decision) => answerVia(id, decision, 'voice')), [answerVia]);

  useEffect(
    () =>
      subscribe((message) => {
        if (isGateMessage(message)) dispatch(message);
      }),
    [subscribe],
  );
  useEffect(() => {
    if (!connected) dispatch({ type: 'disconnected' });
  }, [connected]);

  const current = pending[0] ?? null;
  const currentId = current?.id;
  useEffect(() => {
    if (!current) return;
    void voice.ask(current, speak);
    return () => voice.clear();
    // Only a different confirmation restarts the question.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId, voice, speak]);

  return {
    current,
    waitingCount: pending.length,
    answer: useCallback((id: string, decision: GateDecision) => answerVia(id, decision, 'click'), [answerVia]),
    onSentence: useCallback((sentence: string) => voice.hear(sentence), [voice]),
  };
}
