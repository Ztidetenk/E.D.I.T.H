import type { GateAllowedMessage } from '@edith/shared/gate';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { onServerMessage, sendMessage } from '../lib/link';
import { setHud, useHud } from '../lib/store';
import { ConfirmationGate } from './ConfirmationGate';
import { PermissionCard } from './PermissionCard';
import { useConfirmationGate } from './useConfirmationGate';
import { gateVoiceLink } from './voiceLink';

const speak = (text: string) => gateVoiceLink.speak(text);

/** The gate wired to the HUD's socket, reticle and voice. */
export function GatePanel() {
  const connected = useHud((hud) => hud.link !== 'closed');
  const gate = useConfirmationGate({ connected, subscribe: onServerMessage, send: sendMessage, speak });

  useEffect(
    () =>
      onServerMessage((message) => {
        if (message.type !== 'gate.allowed') return;
        const { allowed, auto } = message as unknown as GateAllowedMessage;
        setHud({ allowed, autoApprove: auto });
      }),
    [],
  );

  const question = gate.current?.kind === 'permission';
  // Only the lock turns the core crimson. An ordinary question leaves it alone.
  const action = question ? null : (gate.current?.action ?? null);
  useEffect(() => {
    setHud({ gate: action });
    return () => setHud({ gate: null });
  }, [action]);

  const { onSentence } = gate;
  useEffect(() => {
    gateVoiceLink.onSentence = onSentence;
    return () => {
      gateVoiceLink.onSentence = () => false;
    };
  }, [onSentence]);

  if (question) return <PermissionCard gate={gate} talkKey={gateVoiceLink.talkKey} />;
  // Outside the center stage, so that no drawer or wing can cover it.
  return createPortal(<ConfirmationGate gate={gate} talkKey={gateVoiceLink.talkKey} />, document.body);
}
