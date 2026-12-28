import type { AskLevel } from '@edith/shared/gate';
import { ShieldCheck, ShieldOff, X } from 'lucide-react';
import { Popover } from '../components/ui';
import { sendMessage } from '../lib/link';
import { useHud } from '../lib/store';

const LEVELS: { ask: AskLevel; label: string; detail: string }[] = [
  { ask: 'never', label: 'Never', detail: 'She does everything without asking, deleting files included. Her drones do too.' },
  { ask: 'risky', label: 'Risky only', detail: 'She asks before commands that delete, reset or publish, and does the rest without asking.' },
  { ask: 'all', label: 'New actions', detail: 'She asks before anything new, unless you always allow it.' },
];

/** When E.D.I.T.H. asks, and everything the person always allows, each with a button to take it back. */
export function AllowedControl() {
  const allowed = useHud((hud) => hud.allowed);
  const ask = useHud((hud) => hud.ask);
  const level = LEVELS.find((item) => item.ask === ask);
  return (
    <Popover
      label={level ? `Approvals: ${level.label.toLowerCase()}` : 'Approvals'}
      icon={ask === 'never' ? ShieldOff : ShieldCheck}
      className="w-96 max-w-[90vw] bg-[#04080f]! py-3 pr-2 pl-3.5"
    >
      <div className="mb-3 border-b border-white/[0.06] pr-2 pb-3">
        <p className="micro mb-2">Ask me</p>
        <div className="flex gap-1.5" role="group" aria-label="Ask me">
          {LEVELS.map(({ ask: value, label }) => (
            <button
              key={value}
              type="button"
              className={`btn flex-1 ${value === ask ? 'border-ice/50! bg-ice/15! text-optic!' : ''}`}
              aria-pressed={value === ask}
              onClick={() => sendMessage({ type: 'gate.ask', ask: value })}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[0.6875rem] leading-relaxed text-slate-400">{level?.detail ?? 'Waiting for the server.'}</p>
      </div>
      <p className="micro mb-2">Always allowed</p>
      {allowed.length === 0 ? (
        <p className="pr-2 text-xs leading-relaxed text-slate-400">
          Nothing yet. With New actions on, pick Always allow on a question to add it here.
        </p>
      ) : (
        <ul className="max-h-[50vh] overflow-y-auto">
          {allowed.map(({ id, title, action, covers }) => (
            <li key={id} className="flex items-start gap-2 border-t border-white/[0.06] py-2 first:border-0 first:pt-0">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium break-words text-optic">{title}</p>
                <p className="mt-0.5 line-clamp-4 font-data text-[0.6875rem] break-all text-ice-soft" title={action}>
                  {action}
                </p>
                <p className="mt-0.5 text-[0.6875rem] text-slate-500">{covers}</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Ask again: ${title}`}
                title="Take back, so that she asks again"
                onClick={() => sendMessage({ type: 'gate.forget', id })}
              >
                <X />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Popover>
  );
}
