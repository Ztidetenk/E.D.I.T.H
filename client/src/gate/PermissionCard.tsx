import { useEffect, useState } from 'react';
import { ShieldQuestion } from 'lucide-react';
import { ANSWER_DELAY_MS } from './ConfirmationGate';
import type { GateController } from './useConfirmationGate';

interface Props {
  gate: GateController;
  /** The key to hold for a spoken answer, or null when voice cannot be used. */
  talkKey: string | null;
}

/** An ordinary question. It never takes the focus, so the person can keep typing. */
export function PermissionCard({ gate, talkKey }: Props) {
  const { current, waitingCount, answer } = gate;
  const id = current?.id;
  // The id whose buttons are live. A click already on its way must not answer a new question.
  const [ready, setReady] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    const guard = setTimeout(() => setReady(id), ANSWER_DELAY_MS);
    return () => clearTimeout(guard);
  }, [id]);
  if (!current) return null;

  const live = ready === current.id;
  return (
    <section
      key={current.id}
      aria-label="Permission needed"
      className="drawer glass glass-solid absolute inset-x-0 bottom-22 z-30 mx-auto flex max-h-[48vh] bg-[#04080f]! w-[min(38rem,calc(100%-2rem))] flex-col gap-3 px-5 py-4"
    >
      <header className="flex items-center gap-2.5">
        <ShieldQuestion className="size-4.5 shrink-0 text-ice" strokeWidth={1.75} aria-hidden />
        <h2 className="hero min-w-0 flex-1 text-[0.9375rem] leading-snug font-medium break-words" role="status">
          {current.title ?? 'Permission needed'}?
        </h2>
        {waitingCount > 1 && <span className="meta shrink-0">{waitingCount - 1} more waiting</span>}
      </header>
      <pre
        tabIndex={0}
        aria-label="Exactly what will happen"
        className="m-0 min-h-10 overflow-auto rounded-lg border border-white/[0.07] bg-black/40 px-3 py-2 font-data text-xs leading-relaxed break-words whitespace-pre-wrap text-optic [overflow-wrap:anywhere]"
      >
        {current.action}
      </pre>
      <div className="text-xs leading-relaxed text-slate-400">
        {current.note && <p className="line-clamp-3">She says: {current.note}</p>}
        {current.reasons.map((reason) => (
          <p key={reason} className="break-words">
            {reason}
          </p>
        ))}
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn flex-1" disabled={!live} onClick={() => answer(current.id, 'abort')}>
          Deny
        </button>
        {current.remember && (
          <button type="button" className="btn flex-1" disabled={!live} onClick={() => answer(current.id, 'always')}>
            Always allow
          </button>
        )}
        <button
          type="button"
          className="btn flex-1 border-ice/50! bg-ice/15! text-optic! hover:enabled:bg-ice/25!"
          disabled={!live}
          onClick={() => answer(current.id, 'confirm')}
        >
          Allow once
        </button>
      </div>
      {(current.remember || talkKey) && (
        <footer className="text-[0.6875rem] leading-relaxed text-slate-500">
          {current.remember && <p>Always allow covers: {lowerFirst(current.remember)}.</p>}
          {talkKey && (
            <p>
              Or hold {talkKey} and say “Allow”{current.remember && ', “Always allow”'} or “Deny”.
            </p>
          )}
        </footer>
      )}
    </section>
  );
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
