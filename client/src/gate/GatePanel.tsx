import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { onServerMessage, sendMessage } from '../lib/link';
import { setHud, useHud } from '../lib/store';
import { ConfirmationGate } from './ConfirmationGate';
import { useConfirmationGate } from './useConfirmationGate';
import { gateVoiceLink } from './voiceLink';

const speak = (text: string) => gateVoiceLink.speak(text);

/** The gate wired to the HUD's socket, reticle and voice. */
export function GatePanel() {
  const connected = useHud((hud) => hud.link !== 'closed');
  const listening = useHud((hud) => hud.listening);
  const gate = useConfirmationGate({ connected, subscribe: onServerMessage, send: sendMessage, speak });

  const action = gate.current?.action ?? null;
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

  // Outside the center stage, so that no drawer or wing can cover it.
  return createPortal(<ConfirmationGate gate={gate} listening={listening} />, document.body);
}
