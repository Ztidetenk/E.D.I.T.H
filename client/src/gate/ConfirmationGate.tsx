import { useEffect, useRef, useState } from 'react';
import type { GateController } from './useConfirmationGate';
import './ConfirmationGate.css';

/** A click already on its way when the dialog appears must not confirm it. */
const CONFIRM_DELAY_MS = 600;

interface Props {
  gate: GateController;
  /** Whether the microphone is on, so the hint is only shown when it is true. */
  listening: boolean;
}

export function ConfirmationGate({ gate, listening }: Props) {
  const { current, waitingCount, answer } = gate;
  // The key gives each confirmation its own countdown and click guard.
  return current ? (
    <GateDialog key={current.id} confirmation={current} waitingCount={waitingCount} answer={answer} listening={listening} />
  ) : null;
}

interface DialogProps {
  confirmation: NonNullable<GateController['current']>;
  waitingCount: number;
  answer: GateController['answer'];
  listening: boolean;
}

function GateDialog({ confirmation, waitingCount, answer, listening }: DialogProps) {
  const { id, action, kind, reasons, source, expiresAt } = confirmation;
  const [ready, setReady] = useState(false);
  const [now, setNow] = useState(Date.now);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Focus the panel and not a button, so that a stray Enter does nothing.
    dialog.current?.focus();
    const guard = setTimeout(() => setReady(true), CONFIRM_DELAY_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(guard);
      clearInterval(tick);
    };
  }, []);

  const left = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;

  return (
    <div className="gate" role="presentation">
      <div
        ref={dialog}
        className="gate__panel"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="gate-title"
        aria-describedby="gate-action gate-reasons"
        tabIndex={-1}
      >
        <header className="gate__header">
          <h2 id="gate-title">CONFIRM EXECUTION</h2>
          <span>{source}</span>
        </header>
        <pre id="gate-action" className="gate__action" tabIndex={0} aria-label={kind === 'protocol' ? 'Protocol' : 'Command'}>
          {action}
        </pre>
        <ul id="gate-reasons" className="gate__reasons">
          {reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
        <div className="gate__buttons">
          <button type="button" className="gate__abort" onClick={() => answer(id, 'abort')}>
            ABORT
          </button>
          <button type="button" className="gate__confirm" disabled={!ready} onClick={() => answer(id, 'confirm')}>
            CONFIRM
          </button>
        </div>
        <footer className="gate__footer">
          <span>{listening && 'Say “Execute” or “Abort”'}</span>
          <span>
            {waitingCount > 1 && `${waitingCount - 1} more waiting · `}Aborts in {clock}
          </span>
        </footer>
      </div>
    </div>
  );
}
