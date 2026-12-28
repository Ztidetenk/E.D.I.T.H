import type { GateAnswerMessage, PendingConfirmation } from '@edith/shared/gate';
import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { gateReducer, isGateMessage } from './gateState';
import { GateVoice, type GateAnswer } from './gateVoice';

export interface GateConnection {
  connected: boolean;
  /** Calls the listener for every socket message and returns an unsubscribe function. */
  subscribe: (listener: (message: { type: string }) => void) => () => void;
  send: (message: GateAnswerMessage) => void;
  /** Must resolve when the audio has ended. Pass a stable function. */
  speak: (text: string) => Promise<unknown>;
}

export interface GateController {
  /** What to show. Anything but a permission question turns the reticle crimson. */
  current: PendingConfirmation | null;
  waitingCount: number;
  answer: (id: string, answer: GateAnswer) => void;
  /** Feed every finished spoken sentence here first. True means the gate used it. */
  onSentence: (sentence: string) => boolean;
}

export function useConfirmationGate({ connected, subscribe, send, speak }: GateConnection): GateController {
  const [pending, dispatch] = useReducer(gateReducer, []);
  const sendRef = useRef(send);
  sendRef.current = send;

  const answerVia = useCallback((id: string, answer: GateAnswer, via: GateAnswerMessage['via']) => {
    // The dialog closes when the server confirms with gate.resolved, not before.
    const always = answer === 'always';
    sendRef.current({ type: 'gate.answer', id, decision: always ? 'confirm' : answer, ...(always && { always }), via });
  }, []);
  const voice = useMemo(() => new GateVoice((id, answer) => answerVia(id, answer, 'voice')), [answerVia]);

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
    answer: useCallback((id: string, answer: GateAnswer) => answerVia(id, answer, 'click'), [answerVia]),
    onSentence: useCallback((sentence: string) => voice.hear(sentence), [voice]),
  };
}
